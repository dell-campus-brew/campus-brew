-- Campus Brew — PostgreSQL schema
-- Run once on an empty database:  psql "$DATABASE_URL" -f db/schema.sql

CREATE TABLE IF NOT EXISTS menu_items (
  item_id     SERIAL PRIMARY KEY,
  code        VARCHAR(20)   NOT NULL UNIQUE,   -- the id used by the page, e.g. "filter"
  name        VARCHAR(80)   NOT NULL,
  category    VARCHAR(30)   NOT NULL,
  price       NUMERIC(6,2)  NOT NULL CHECK (price >= 0),
  available   BOOLEAN       NOT NULL DEFAULT TRUE,
  description VARCHAR(200),
  emoji       VARCHAR(8),
  tag         VARCHAR(20),
  sort_order  SMALLINT      NOT NULL DEFAULT 0
);

-- One row per pickup time of day. The actual date lives on the order.
CREATE TABLE IF NOT EXISTS pickup_slots (
  slot_id   SERIAL PRIMARY KEY,
  slot_time TIME     NOT NULL UNIQUE,
  capacity  SMALLINT NOT NULL DEFAULT 6 CHECK (capacity > 0)
);

CREATE TABLE IF NOT EXISTS orders (
  order_id      SERIAL PRIMARY KEY,
  order_code    VARCHAR(10)  NOT NULL UNIQUE,
  customer_name VARCHAR(80)  NOT NULL,
  phone         VARCHAR(20),
  pickup_at     TIMESTAMPTZ  NOT NULL,
  slot_id       INTEGER      NOT NULL REFERENCES pickup_slots(slot_id),
  status        VARCHAR(20)  NOT NULL DEFAULT 'new'
                CHECK (status IN ('new','preparing','ready','collected')),
  total         NUMERIC(8,2) NOT NULL CHECK (total >= 0),
  placed_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
  order_id   INTEGER  NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  item_id    INTEGER  NOT NULL REFERENCES menu_items(item_id),
  quantity   SMALLINT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(6,2) NOT NULL,
  PRIMARY KEY (order_id, item_id)
);

CREATE TABLE IF NOT EXISTS staff_users (
  user_id       SERIAL PRIMARY KEY,
  username      VARCHAR(40)  NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL,
  role          VARCHAR(20)  NOT NULL DEFAULT 'staff'
);

-- The dashboard asks for open orders by pickup time, and the student tracker
-- looks an order up by its code, so both get an index.
CREATE INDEX IF NOT EXISTS orders_pickup_idx ON orders (pickup_at);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
