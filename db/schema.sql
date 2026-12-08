-- Hot Rod: schema.
--
-- The demo runs in memory. This is the schema the real game needs, written
-- out now so the data model is settled before any code depends on it.
--
-- Money is stored in integer cents. Never floats: a float dollar amount
-- will drift, and in a game where players trade cars, drift becomes theft.

BEGIN;

CREATE TABLE IF NOT EXISTS players (
  id          BIGSERIAL PRIMARY KEY,
  -- The client's chosen name, shown on the leaderboards.
  display_name TEXT NOT NULL,
  -- Where the authentication token lives. Null for guests.
  auth_id     TEXT UNIQUE,
  cash_cents  BIGINT NOT NULL DEFAULT 75000,
  -- The highest ladder rung this player has beaten.
  ladder_beaten INT NOT NULL DEFAULT -1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS players_ladder_idx ON players (ladder_beaten DESC);

-- The catalog is static in the demo. In the real game it belongs in the
-- database so the economy can be rebalanced without a deploy.
CREATE TABLE IF NOT EXISTS parts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  slot        TEXT NOT NULL,
  -- Price in cents.
  price_cents BIGINT NOT NULL CHECK (price_cents >= 0),
  -- NULL means it fits any engine family or make.
  family      TEXT,
  make        TEXT,
  hp          INT NOT NULL DEFAULT 0,
  vmax_kmh    INT NOT NULL DEFAULT 0,
  grip        INT NOT NULL DEFAULT 1,
  mass_kg     NUMERIC(8,2) NOT NULL DEFAULT 0,
  is_stock    BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS cars (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  make        TEXT NOT NULL,
  year        INT NOT NULL,
  price_cents BIGINT NOT NULL CHECK (price_cents > 0),
  mass_kg     NUMERIC(8,2) NOT NULL,
  family      TEXT NOT NULL
);

-- A car in a player's garage.
--
-- The build is stored as a jsonb map of slot to part id. The alternative,
-- one row per fitted part, makes every read of a car a join and every write
-- a transaction; the garage is read and written constantly.
CREATE TABLE IF NOT EXISTS owned_cars (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  car_id      TEXT NOT NULL REFERENCES cars (id),
  build       JSONB NOT NULL,
  -- Condition of each fitted part, slot to a value between 0 and 1.
  conditions  JSONB NOT NULL DEFAULT '{}'::jsonb,
  color       TEXT NOT NULL DEFAULT '#8b1f1f',
  -- Index in the garage. The bay is one slot, but a garage holds several.
  bay         INT NOT NULL DEFAULT 0,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_id, car_id)
);

-- Parts owned but not fitted to any car.
CREATE TABLE IF NOT EXISTS spare_parts (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  part_id     TEXT NOT NULL REFERENCES parts (id),
  -- Condition between 0 and 1.
  condition   NUMERIC(4,3) NOT NULL DEFAULT 1.0 CHECK (condition BETWEEN 0 AND 1),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS spare_parts_player_idx ON spare_parts (player_id);

-- Every race, for the leaderboard and for dispute resolution.
--
-- The seed is stored because the race is deterministic: given the build and
-- the seed, anyone can recompute the result. That is what makes a leaderboard
-- auditable.
CREATE TABLE IF NOT EXISTS races (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- Snapshot of the car as it raced, so the result stays valid even after
  -- the car is sold or rebuilt.
  build       JSONB NOT NULL,
  car_id      TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'drag',
  seed        BIGINT NOT NULL,
  elapsed_ms  INT NOT NULL,
  finished    BOOLEAN NOT NULL,
  failure     TEXT NOT NULL DEFAULT 'none',
  top_speed_kmh NUMERIC(8,2) NOT NULL DEFAULT 0,
  damage      NUMERIC(4,3) NOT NULL DEFAULT 0,
  raced_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS races_player_time_idx ON races (player_id, elapsed_ms);

-- Global leaderboard: the best time per player per car.
CREATE OR REPLACE VIEW leaderboard AS
SELECT DISTINCT ON (r.player_id, r.car_id)
  r.player_id,
  p.display_name,
  r.car_id,
  r.elapsed_ms,
  r.seed,
  r.raced_at
FROM races r
JOIN players p ON p.id = r.player_id
WHERE r.finished
ORDER BY r.player_id, r.car_id, r.elapsed_ms ASC;

-- The economy ledger. Every change to a player's cash goes through here, so
-- the history is complete and an exploit can be traced.
--
-- This is the table that makes the "strip the car and sell the parts" bug
-- detectable in production instead of in a test.
CREATE TABLE IF NOT EXISTS ledger (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- Positive for money in, negative for money out.
  amount_cents BIGINT NOT NULL,
  -- What caused it: 'buy_car', 'sell_car', 'buy_part', 'sell_part',
  -- 'purse', 'pink_slips', 'adjustment'.
  reason      TEXT NOT NULL,
  -- Free form detail: which car, which part, which race.
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_player_idx ON ledger (player_id, created_at DESC);

-- Pink slip races. The winner takes the loser's car and every part on it.
CREATE TABLE IF NOT EXISTS pink_slips (
  id            BIGSERIAL PRIMARY KEY,
  winner_id     BIGINT NOT NULL REFERENCES players (id),
  loser_id      BIGINT NOT NULL REFERENCES players (id),
  winner_car_id BIGINT NOT NULL REFERENCES owned_cars (id),
  loser_car_id  BIGINT NOT NULL REFERENCES owned_cars (id),
  -- The car and its parts as they were when the bet was settled, so the
  -- transfer can be audited.
  transferred   JSONB NOT NULL,
  settled_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The ladder of bots. A static table because the bots are part of the game
-- design, not player data.
CREATE TABLE IF NOT EXISTS ladder_rungs (
  index        INT PRIMARY KEY,
  name         TEXT NOT NULL,
  car_id       TEXT NOT NULL REFERENCES cars (id),
  build        JSONB NOT NULL,
  accel_scale  NUMERIC(5,3) NOT NULL,
  vmax_scale   NUMERIC(5,3) NOT NULL,
  seed         BIGINT NOT NULL
);

COMMIT;
