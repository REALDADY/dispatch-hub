-- Users and roles -----------------------------------------------------------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'dispatcher', 'driver')),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- Refresh tokens: only a SHA-256 hash is stored. Tokens issued from one login
-- share a family_id so that reuse of a rotated token can revoke the whole chain.
CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id   uuid NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  replaced_by uuid REFERENCES refresh_tokens (id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- Customers ------------------------------------------------------------------
CREATE TABLE customers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  phone      text NOT NULL,
  area       text NOT NULL,
  address    text NOT NULL,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customers_name_idx ON customers (lower(name));

-- Orders ---------------------------------------------------------------------
CREATE SEQUENCE order_number_seq START 1001;

CREATE TABLE orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference     text NOT NULL UNIQUE DEFAULT ('DH-' || nextval('order_number_seq')),
  customer_id   uuid NOT NULL REFERENCES customers (id),
  driver_id     uuid REFERENCES users (id),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'assigned', 'out_for_delivery', 'delivered', 'cancelled')),
  product       text NOT NULL,
  quantity      integer NOT NULL CHECK (quantity > 0),
  delivery_date date NOT NULL,
  notes         text,
  created_by    uuid NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_driver_required CHECK (
    status IN ('pending', 'cancelled') OR driver_id IS NOT NULL
  )
);
CREATE INDEX orders_status_idx ON orders (status);
CREATE INDEX orders_driver_idx ON orders (driver_id);
CREATE INDEX orders_delivery_date_idx ON orders (delivery_date);
CREATE INDEX orders_created_at_idx ON orders (created_at DESC);

-- Append-only audit trail of everything that happened to an order.
CREATE TABLE order_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  actor_id    uuid NOT NULL REFERENCES users (id),
  type        text NOT NULL CHECK (type IN ('created', 'assigned', 'status_changed')),
  from_status text,
  to_status   text,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, created_at);
