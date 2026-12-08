// One small data layer so the same queries run on PostgreSQL in Docker and on
// an in-process Postgres (pglite) during local development and testing.
import fs from "node:fs";
import path from "node:path";

const usePglite = Boolean(process.env.PGLITE_DIR);
export const driver = usePglite ? "pglite" : "postgres";

let pool = null;
let lite = null;

export async function init() {
  if (usePglite) {
    const { PGlite } = await import("@electric-sql/pglite");
    lite = new PGlite(process.env.PGLITE_DIR);
    await lite.waitReady;
  } else {
    const { default: pg } = await import("pg");
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30000,
    });
    pool.on("error", (err) => console.error("[db] pool error:", err.message));
  }
  await migrate();
  console.log(`[db] ready (${driver})`);
}

// Run the schema and the seed every boot: both files are written to be safe to
// repeat, so a fresh database sets itself up and an existing one is untouched.
async function migrate() {
  const here = path.dirname(new URL(import.meta.url).pathname);
  for (const file of ["../db/schema.sql", "../db/seed.sql"]) {
    const sql = fs.readFileSync(path.join(here, file), "utf8");
    if (lite) await lite.exec(sql);
    else await pool.query(sql);
  }
}

export async function q(text, params = []) {
  if (lite) {
    const res = await lite.query(text, params);
    return res.rows;
  }
  const res = await pool.query(text, params);
  return res.rows;
}

// Run several statements as one transaction. Everything is rolled back if the
// callback throws, so a half-saved order can never reach the dashboard.
export async function tx(fn) {
  if (lite) {
    await lite.exec("BEGIN");
    try {
      const out = await fn(q);
      await lite.exec("COMMIT");
      return out;
    } catch (err) {
      await lite.exec("ROLLBACK");
      throw err;
    }
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const run = async (text, params = []) => (await client.query(text, params)).rows;
    const out = await fn(run);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function end() {
  if (lite) await lite.close();
  if (pool) await pool.end();
}
