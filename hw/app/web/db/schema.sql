-- CWN Final Homework · PostgreSQL schema (SPEC sections 2 and 5). Idempotent: every statement is safe to re-run;
-- migrate.ts runs this whole file on every server start under an advisory lock.
--
-- Where uploaded images live: IN THE DATABASE, in items.file_bytes (bytea). Reason: no volume to mount, a reset
-- (hw_reset) clears them with the rows, and the dispatcher reads them in the same transaction scope. Never
-- SELECT file_bytes in list queries (/results, /report): select it only in the dispatcher when it builds the AI request.
--
-- Time: all timestamps are timestamptz (UTC on the wire). The report day is the Asia/Bangkok calendar day of submit.

-- ---------------------------------------------------------------------------------------------------------
-- users: seeded by seed.ts (staff1/staff2 submitters U1/U2, reviewer1 all units, admin1). Reset keeps users.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  username      text   NOT NULL UNIQUE,
  password_hash text   NOT NULL,                                   -- bcrypt
  role          text   NOT NULL CHECK (role IN ('submitter', 'reviewer', 'admin')),
  unit          text   CHECK (unit IN ('U1', 'U2')),               -- NULL for reviewer (all units) and admin
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------------------------------------
-- batches: one row per submit click. Rejected batches (G1/G2/G3/G6) never get a row (nor any item).
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS batches (
  id          bigserial PRIMARY KEY,
  user_id     integer     NOT NULL REFERENCES users (id),
  unit        text        NOT NULL CHECK (unit IN ('U1', 'U2')),
  urgent      boolean     NOT NULL DEFAULT false,                  -- G3: the whole batch is urgent or not
  size        integer     NOT NULL CHECK (size BETWEEN 1 AND 30),  -- G1
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- seq for items.seq: global, starts at 1, NOT reset by restarts, only by hw_reset() (/api/test/reset).
-- Call nextval('item_seq') inside the pick transaction after the dispatcher_state row is locked, so the order of
-- seq equals the order of picks. The sequence is only taken on the FIRST pick of an item (items.seq IS NULL).
CREATE SEQUENCE IF NOT EXISTS item_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1;

-- ---------------------------------------------------------------------------------------------------------
-- items: the Outbox. One row per image or text.
--   status          QUEUED -> PROCESSING -> OK|WARN|ALERT|INVALID|ERROR. After an override (G8) it holds the status
--                   after override (reports G9 and /results use it).
--   original_status the machine status set when the item reached its final status (never changed by an override);
--                   NULL while QUEUED/PROCESSING. data-original-status renders this.
--   item_name       image: the file name · text: the 1-based position in the batch as a string ('1','2',...)
--                   (this is data-item).
--   text            the text of a text item (NULL for images). Characters = [...s.trim()].length (G2).
--   file_*          the image (NULL for text items).
--   seq             NULL until the first pick; then nextval('item_seq'). attempts 0..3 (G5).
--   upstream / request_id  X-Upstream and X-Request-Id exactly as received on the last (successful or last failed) call.
--   raw / answer    raw AI reply (section 4) and problem.toAnswer(raw); answer is NULL on ERROR.
--   report_date     Asia/Bangkok day of received_at (G9), generated so it can never disagree.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS items (
  id              bigserial PRIMARY KEY,
  batch_id        bigint      NOT NULL REFERENCES batches (id) ON DELETE CASCADE,
  user_id         integer     NOT NULL REFERENCES users (id),
  unit            text        NOT NULL CHECK (unit IN ('U1', 'U2')),
  urgent          boolean     NOT NULL DEFAULT false,
  kind            text        NOT NULL CHECK (kind IN ('image', 'text')),
  item_name       text        NOT NULL,
  text            text,
  file_name       text,
  file_mime       text,
  file_size       integer,
  file_bytes      bytea,
  status          text        NOT NULL DEFAULT 'QUEUED'
                  CHECK (status IN ('QUEUED', 'PROCESSING', 'OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
  original_status text        CHECK (original_status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
  seq             bigint      UNIQUE,
  attempts        integer     NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  upstream        text,
  request_id      text,
  raw             jsonb,
  answer          jsonb,
  last_error      text,
  received_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at      timestamptz,                                     -- first pick
  finished_at     timestamptz,
  overridden_at   timestamptz,                                     -- set by the latest override (G8), NULL if none
  report_date     date GENERATED ALWAYS AS ((received_at AT TIME ZONE 'Asia/Bangkok')::date) STORED,
  CONSTRAINT items_payload_chk CHECK (
    (kind = 'text' AND text IS NOT NULL) OR (kind = 'image' AND file_bytes IS NOT NULL)
  )
);

-- Dispatcher pick (G4): the queue only; urgent first, FIFO by received_at, id breaks ties inside a batch.
CREATE INDEX IF NOT EXISTS items_queue_idx    ON items (urgent DESC, received_at, id) WHERE status = 'QUEUED';
-- General (status, urgent, received_at): counts for G6 (normal QUEUED + PROCESSING) and telemetry-pending.
CREATE INDEX IF NOT EXISTS items_status_idx   ON items (status, urgent, received_at);
-- /results: newest first per unit (submitter) or all (reviewer).
CREATE INDEX IF NOT EXISTS items_recent_idx   ON items (received_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS items_unit_recent_idx ON items (unit, received_at DESC, id DESC);
-- /report: per Bangkok day and unit.
CREATE INDEX IF NOT EXISTS items_report_idx   ON items (report_date, unit, status);
CREATE INDEX IF NOT EXISTS items_batch_idx    ON items (batch_id);

-- ---------------------------------------------------------------------------------------------------------
-- overrides (G8): history of reviewer corrections. The item's status is updated in the same transaction.
-- reason length >= 10 Unicode code points after trim is checked by the API (char_length counts code points too).
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS overrides (
  id          bigserial PRIMARY KEY,
  item_id     bigint      NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  from_status text        NOT NULL,                                -- status before this override
  to_status   text        NOT NULL CHECK (to_status IN ('OK', 'WARN', 'ALERT', 'INVALID')),
  reason      text        NOT NULL CHECK (char_length(btrim(reason)) >= 10),
  by_user_id  integer     NOT NULL REFERENCES users (id),
  by_username text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS overrides_item_idx ON overrides (item_id, id);

-- ---------------------------------------------------------------------------------------------------------
-- dispatcher_state: exactly one row (id = 1). Every pick locks it with SELECT ... FOR UPDATE, so picks are
-- serialized and urgent_streak (urgent picks in a row while a normal item was QUEUED, G4) is consistent.
-- paused is the persisted pause flag (tests: /api/test/dispatcher); reset sets it to false.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dispatcher_state (
  id            integer PRIMARY KEY CHECK (id = 1),
  urgent_streak integer     NOT NULL DEFAULT 0,
  paused        boolean     NOT NULL DEFAULT false,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO dispatcher_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------------------------------------
-- telemetry: one row per upstream (value of X-Upstream, e.g. '172.18.0.4:8101'). Cleared by reset.
--   count      200 answers since reset                 last_ok     the last request to it succeeded?
--   last_at    time of the last request                last_ok_at  time of the last 200 (for the 30 s rule)
-- state = down when last_ok = false, or last_ok_at older than 30 s while another upstream answered (computed in code).
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS telemetry (
  upstream    text PRIMARY KEY,
  count       integer     NOT NULL DEFAULT 0,
  last_ok     boolean,
  last_status integer,
  last_at     timestamptz,
  last_ok_at  timestamptz
);

-- ---------------------------------------------------------------------------------------------------------
-- hw_reset(): used by POST /api/test/reset. Clears batches/items/overrides/telemetry, keeps users, restarts item ids,
-- seq goes back to 0 (next nextval = 1), urgent streak = 0, dispatcher running (paused = false).
-- The web also clears its in-memory counters with the dispatcher's resetCounters().
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hw_reset() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  TRUNCATE overrides, items, batches, telemetry RESTART IDENTITY;
  PERFORM setval('item_seq', 1, false);
  UPDATE dispatcher_state SET urgent_streak = 0, paused = false, updated_at = now() WHERE id = 1;
END;
$$;
