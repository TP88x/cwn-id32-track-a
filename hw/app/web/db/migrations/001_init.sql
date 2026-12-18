CREATE TABLE users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('staff','reviewer','admin')),
  unit          text CHECK (unit IN ('U1','U2'))
);

CREATE TABLE batches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    int NOT NULL REFERENCES users(id),
  unit       text NOT NULL,
  urgent     boolean NOT NULL DEFAULT false,
  n_items    int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id     uuid NOT NULL REFERENCES batches(id),
  unit         text NOT NULL,
  urgent       boolean NOT NULL DEFAULT false,
  item_label   text NOT NULL,
  file         bytea NOT NULL,
  img_w        int NOT NULL,
  img_h        int NOT NULL,
  status       text NOT NULL DEFAULT 'QUEUED'
               CHECK (status IN ('QUEUED','PROCESSING','OK','WARN','ALERT','INVALID','ERROR')),
  model_status text,
  seq          bigint,
  attempts     int NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  upstream     text,
  request_id   text,
  raw          jsonb,
  answer       jsonb,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  picked_at    timestamptz,
  finished_at  timestamptz
);
CREATE INDEX items_pick_idx ON items (status, urgent, created_at);
CREATE INDEX items_unit_idx ON items (unit, created_at DESC);
CREATE INDEX items_batch_idx ON items (batch_id);

CREATE TABLE attempts (
  id          bigserial PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES items(id),
  n           int NOT NULL CHECK (n BETWEEN 1 AND 3),
  upstream    text,
  request_id  text,
  http_status int NOT NULL DEFAULT 0,
  error       text,
  t_send      timestamptz NOT NULL DEFAULT now(),
  t_recv      timestamptz
);
CREATE INDEX attempts_item_idx ON attempts (item_id);

CREATE TABLE overrides (
  id         bigserial PRIMARY KEY,
  item_id    uuid NOT NULL REFERENCES items(id),
  user_id    int NOT NULL REFERENCES users(id),
  old_status text NOT NULL,
  new_status text NOT NULL,
  reason     text NOT NULL,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX overrides_item_idx ON overrides (item_id);

CREATE TABLE dispatcher_state (
  id                 int PRIMARY KEY CHECK (id = 1),
  paused             boolean NOT NULL DEFAULT false,
  consecutive_urgent int NOT NULL DEFAULT 0,
  next_seq           bigint NOT NULL DEFAULT 1
);
INSERT INTO dispatcher_state (id) VALUES (1);
