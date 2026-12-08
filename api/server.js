// Campus Brew API — the small server between the website and PostgreSQL.
// It is the only thing that talks to the database, so the browser never sees a
// password and every rule (slot limit, totals, status flow) is enforced here.
import http from "node:http";
import crypto from "node:crypto";
import { init, q, tx, end, driver } from "./db.js";

const PORT = Number(process.env.PORT || 8080);
const TZ = process.env.CAFE_TZ || "Asia/Karachi";
const SECRET = process.env.STAFF_SECRET || crypto.randomBytes(32).toString("hex");
const STAFF_PIN = process.env.STAFF_PIN || "4747";
const MAX_BODY = 64 * 1024;

/* ---------------------------------- auth --------------------------------- */

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

function checkPin(pin, stored) {
  const [scheme, salt, hash] = String(stored).split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const test = crypto.scryptSync(pin, salt, 32);
  const known = Buffer.from(hash, "hex");
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

function makeToken(username) {
  const body = Buffer.from(JSON.stringify({
    sub: username,
    exp: Date.now() + 8 * 60 * 60 * 1000,      // one café shift
  })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function readToken(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  if (sig.length !== want.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/* -------------------------------- helpers -------------------------------- */

const STATUS_FLOW = { new: "preparing", preparing: "ready", ready: "collected" };

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

const ORDER_SELECT = `
  SELECT o.order_id, o.order_code, o.customer_name, o.status, o.total,
         o.placed_at, o.pickup_at,
         COALESCE(json_agg(json_build_object(
           'name', m.name, 'emoji', m.emoji, 'qty', i.quantity,
           'price', i.unit_price) ORDER BY m.sort_order)
           FILTER (WHERE i.order_id IS NOT NULL), '[]') AS items
  FROM orders o
  LEFT JOIN order_items i ON i.order_id = o.order_id
  LEFT JOIN menu_items  m ON m.item_id   = i.item_id
`;

// Timestamps come back as Date objects from the driver, or as ISO text from
// pglite — either way the page wants a plain number of milliseconds.
const ms = (v) => (v instanceof Date ? v.getTime() : Number(v));

function toOrder(row) {
  return {
    code: row.order_code,
    name: row.customer_name,
    status: row.status,
    total: Number(row.total),
    pickupAt: ms(row.pickup_at),
    placedAt: ms(row.placed_at),
    items: (row.items || []).map((it) => ({
      name: it.name, emoji: it.emoji, qty: it.qty, price: Number(it.price),
    })),
  };
}

/* -------------------------------- routes --------------------------------- */

async function health() {
  const [row] = await q("SELECT count(*)::int AS orders FROM orders");
  return { ok: true, database: driver, orders: row.orders, tz: TZ };
}

async function menu() {
  const rows = await q(`
    SELECT code AS id, name, category AS cat, price, available,
           description AS "desc", emoji, tag
    FROM menu_items ORDER BY sort_order, item_id`);
  return rows.map((r) => ({ ...r, price: Number(r.price) }));
}

// The next ten pickup slots, in café time, with the places already taken.
// The server builds this list so every phone agrees on what "1:00 PM" means,
// whatever time zone the visitor's device is set to. No customer details leave
// this endpoint.
async function slotList() {
  const rows = await q(
    `WITH local_now AS (SELECT (now() AT TIME ZONE $1) AS t),
          days  AS (SELECT generate_series(0, 2) AS d),
          times AS (SELECT ts::time AS t
                    FROM generate_series(timestamp '2000-01-01 09:00',
                                         timestamp '2000-01-01 16:45',
                                         interval '15 minutes') ts)
     SELECT (((local_now.t::date + days.d) + times.t) AT TIME ZONE $1) AS slot_at
     FROM local_now, days, times
     ORDER BY 1`,
    [TZ]
  );

  const earliest = Date.now() + 9 * 60000;      // give the kitchen ten minutes
  const upcoming = rows
    .map((r) => (r.slot_at instanceof Date ? r.slot_at : new Date(r.slot_at)))
    .filter((d) => d.getTime() > earliest)
    .slice(0, 10);

  const [capRow] = await q("SELECT capacity FROM pickup_slots ORDER BY slot_id LIMIT 1");
  const capacity = capRow ? capRow.capacity : 6;
  if (!upcoming.length) return { capacity, slots: [] };

  const counts = await q(
    `SELECT (extract(epoch FROM pickup_at) * 1000)::bigint AS pickup, count(*)::int AS booked
     FROM orders
     WHERE status <> 'collected' AND pickup_at = ANY($1::timestamptz[])
     GROUP BY pickup_at`,
    [upcoming.map((d) => d.toISOString())]
  );
  const taken = new Map(counts.map((c) => [Number(c.pickup), c.booked]));

  return {
    capacity,
    now: Date.now(),
    tz: TZ,
    slots: upcoming.map((d) => ({ pickupAt: d.getTime(), booked: taken.get(d.getTime()) || 0 })),
  };
}

async function getOrder(code) {
  const [row] = await q(`${ORDER_SELECT} WHERE o.order_code = $1 GROUP BY o.order_id`, [code]);
  return row ? toOrder(row) : null;
}

async function listOrders(status) {
  const rows = status
    ? await q(`${ORDER_SELECT} WHERE o.status = $1 GROUP BY o.order_id ORDER BY o.placed_at DESC`, [status])
    : await q(`${ORDER_SELECT} GROUP BY o.order_id ORDER BY o.placed_at DESC`);
  return rows.map(toOrder);
}

async function placeOrder(body) {
  const name = String(body.name || "").trim().slice(0, 80) || "Walk-in";
  const pickupAt = Number(body.pickupAt);
  const wanted = Array.isArray(body.items) ? body.items : [];

  if (!Number.isFinite(pickupAt) || pickupAt <= 0) throw bad(400, "Choose a pickup slot first");
  if (!wanted.length) throw bad(400, "Your cart is empty");

  // Which slot of the day is this, and how many places does it have?
  const [slot] = await q(
    `SELECT slot_id, capacity FROM pickup_slots
     WHERE slot_time = (to_char($1::timestamptz AT TIME ZONE $2, 'HH24:MI'))::time`,
    [new Date(pickupAt).toISOString(), TZ]
  );
  if (!slot) throw bad(400, "That pickup time is not one of the café's slots");

  const codes = wanted.map((w) => String(w.id));
  const items = await q(
    "SELECT item_id, code, name, emoji, price, available FROM menu_items WHERE code = ANY($1)",
    [codes]
  );
  const byCode = new Map(items.map((i) => [i.code, i]));
  const lines = [];
  let total = 0;

  for (const w of wanted) {
    const item = byCode.get(String(w.id));
    const qty = Math.max(1, Math.min(20, Number(w.qty) || 1));
    if (!item) throw bad(400, `Unknown menu item: ${w.id}`);
    if (!item.available) throw bad(409, `${item.name} has just sold out`);
    const price = Number(item.price);
    total += price * qty;
    lines.push({ itemId: item.item_id, qty, price, name: item.name, emoji: item.emoji });
  }

  return tx(async (run) => {
    // Lock the slot row so two phones cannot take the last place together.
    const [locked] = await run("SELECT slot_id, capacity FROM pickup_slots WHERE slot_id = $1 FOR UPDATE", [slot.slot_id]);
    const [{ taken }] = await run(
      "SELECT count(*)::int AS taken FROM orders WHERE slot_id = $1 AND pickup_at = $2 AND status <> 'collected'",
      [locked.slot_id, new Date(pickupAt).toISOString()]
    );
    if (taken >= locked.capacity) throw bad(409, "That slot just filled up - pick another");

    let created = null;
    for (let attempt = 0; attempt < 8 && !created; attempt++) {
      const code = "CB-" + Math.floor(1000 + Math.random() * 9000);
      try {
        [created] = await run(
          `INSERT INTO orders (order_code, customer_name, pickup_at, slot_id, status, total)
           VALUES ($1, $2, $3, $4, 'new', $5) RETURNING order_id`,
          [code, name, new Date(pickupAt).toISOString(), locked.slot_id, total]
        );
      } catch (err) {
        if (err.code !== "23505") throw err;   // 23505 = duplicate order code, try again
      }
    }
    if (!created) throw bad(500, "Could not create an order code, please try again");

    await run(
      `INSERT INTO order_items (order_id, item_id, quantity, unit_price)
       SELECT $1, unnest($2::int[]), unnest($3::int[]), unnest($4::numeric[])`,
      [created.order_id, lines.map((l) => l.itemId), lines.map((l) => l.qty), lines.map((l) => l.price)]
    );

    return {
      code: null,   // filled in below
      id: created.order_id,
      name,
      total,
      pickupAt,
      lines,
    };
  }).then(async (made) => {
    const [row] = await q("SELECT order_code FROM orders WHERE order_id = $1", [made.id]);
    return getOrder(row.order_code);
  });
}

async function setStatus(code, next) {
  const [current] = await q("SELECT order_id, status FROM orders WHERE order_code = $1", [code]);
  if (!current) throw bad(404, "No order with that code");
  if (current.status === next) return getOrder(code);
  if (STATUS_FLOW[current.status] !== next) {
    throw bad(409, `An order cannot go from ${current.status} to ${next}`);
  }
  await q("UPDATE orders SET status = $1 WHERE order_id = $2", [next, current.order_id]);
  return getOrder(code);
}

async function setAvailability(code, available) {
  const rows = await q(
    "UPDATE menu_items SET available = $2 WHERE code = $1 RETURNING code, available",
    [code, Boolean(available)]
  );
  if (!rows.length) throw bad(404, "No menu item with that code");
  return rows[0];
}

async function clearCollected() {
  const rows = await q("DELETE FROM orders WHERE status = 'collected' RETURNING order_id");
  return { deleted: rows.length };
}

async function staffLogin(pin) {
  const [user] = await q("SELECT user_id, username, password_hash FROM staff_users ORDER BY user_id LIMIT 1");
  if (!user) throw bad(500, "No staff account is set up");
  if (!checkPin(String(pin || ""), user.password_hash)) throw bad(401, "That PIN isn't right");
  return { token: makeToken(user.username), user: user.username };
}

/* --------------------------------- errors -------------------------------- */

function bad(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/* --------------------------------- server -------------------------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const p = url.pathname.replace(/^\/api/, "") || "/";
  const method = req.method.toUpperCase();

  try {
    if (method === "GET" && p === "/health") return send(res, 200, await health());
    if (method === "GET" && p === "/menu") return send(res, 200, await menu());
    if (method === "GET" && p === "/slots") return send(res, 200, await slotList());

    if (method === "POST" && p === "/staff/login") {
      return send(res, 200, await staffLogin((await readJson(req)).pin));
    }

    // Public: a student may look up their own order by its code.
    const one = p.match(/^\/orders\/(CB-\d{4})$/);
    if (method === "GET" && one) {
      const order = await getOrder(one[1]);
      if (!order) throw bad(404, "No order with that code");
      return send(res, 200, order);
    }

    if (method === "POST" && p === "/orders") {
      return send(res, 201, await placeOrder(await readJson(req)));
    }

    /* everything below is staff only */
    const staff = readToken(req);
    if (!staff) throw bad(401, "Staff sign-in required");

    if (method === "GET" && p === "/orders") {
      return send(res, 200, await listOrders(url.searchParams.get("status")));
    }
    if (method === "DELETE" && p === "/orders/collected") {
      return send(res, 200, await clearCollected());
    }
    const status = p.match(/^\/orders\/(CB-\d{4})\/status$/);
    if (method === "PATCH" && status) {
      return send(res, 200, await setStatus(status[1], (await readJson(req)).status));
    }
    const stock = p.match(/^\/menu\/([a-z0-9-]+)\/stock$/);
    if (method === "PATCH" && stock) {
      return send(res, 200, await setAvailability(stock[1], (await readJson(req)).available));
    }

    throw bad(404, "Not found");
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error("[api]", method, p, "-", err.message);
    send(res, status, { error: err.message || "Server error" });
  }
});

/* ---------------------------------- boot --------------------------------- */

async function boot() {
  await init();

  // First run only: create the staff account from STAFF_PIN, stored as a hash.
  const [row] = await q("SELECT count(*)::int AS n FROM staff_users");
  if (row.n === 0) {
    await q(
      "INSERT INTO staff_users (username, password_hash, role) VALUES ($1, $2, 'staff')",
      ["cafe-staff", hashPin(STAFF_PIN)]
    );
    console.log("[api] staff account created (PIN stored as a hash)");
  }

  server.listen(PORT, "0.0.0.0", () => console.log(`[api] listening on :${PORT}`));
}

boot().catch((err) => {
  console.error("[api] failed to start:", err);
  process.exit(1);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    server.close();
    await end();
    process.exit(0);
  });
}
