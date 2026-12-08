-- Enfierrado: schema.
--
-- El demo corre en memoria. Este es el schema que necesita el juego real,
-- escrito ahora para que el modelo de datos quede asentado antes de que
-- cualquier código dependa de él.
--
-- La plata se guarda en centavos enteros. Nunca floats: un monto en dólares
-- float se desvía, y en un juego donde los jugadores se comercian autos, la
-- deriva se convierte en robo.

BEGIN;

CREATE TABLE IF NOT EXISTS players (
  id          BIGSERIAL PRIMARY KEY,
  -- El nombre elegido por el cliente, mostrado en los leaderboards.
  display_name TEXT NOT NULL,
  -- Donde vive el token de autenticación. Null para invitados.
  auth_id     TEXT UNIQUE,
  cash_cents  BIGINT NOT NULL DEFAULT 75000,
  -- El peldaño de ladder más alto que venció este jugador.
  ladder_beaten INT NOT NULL DEFAULT -1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS players_ladder_idx ON players (ladder_beaten DESC);

-- El catálogo es estático en el demo. En el juego real pertenece a la base
-- de datos para poder rebalancear la economía sin un deploy.
CREATE TABLE IF NOT EXISTS parts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  slot        TEXT NOT NULL,
  -- Precio en centavos.
  price_cents BIGINT NOT NULL CHECK (price_cents >= 0),
  -- NULL significa que entra en cualquier familia de motor o marca.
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

-- Un auto en el garage de un jugador.
--
-- La build se guarda como un mapa jsonb de slot a id de parte. La
-- alternativa, una fila por parte colocada, convierte cada lectura de un
-- auto en un join y cada escritura en una transacción; el garage se lee y
-- se escribe constantemente.
CREATE TABLE IF NOT EXISTS owned_cars (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  car_id      TEXT NOT NULL REFERENCES cars (id),
  build       JSONB NOT NULL,
  -- Condición de cada parte colocada, slot a un valor entre 0 y 1.
  conditions  JSONB NOT NULL DEFAULT '{}'::jsonb,
  color       TEXT NOT NULL DEFAULT '#8b1f1f',
  -- Índice en el garage. El box es un slot, pero un garage tiene varios.
  bay         INT NOT NULL DEFAULT 0,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_id, car_id)
);

-- Partes compradas pero no colocadas en ningún auto.
CREATE TABLE IF NOT EXISTS spare_parts (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  part_id     TEXT NOT NULL REFERENCES parts (id),
  -- Condición entre 0 y 1.
  condition   NUMERIC(4,3) NOT NULL DEFAULT 1.0 CHECK (condition BETWEEN 0 AND 1),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS spare_parts_player_idx ON spare_parts (player_id);

-- Cada carrera, para el leaderboard y para resolver disputas.
--
-- La semilla se guarda porque la carrera es determinista: dada la build y la
-- semilla, cualquiera puede recomputar el resultado. Eso es lo que hace que
-- un leaderboard sea auditable.
CREATE TABLE IF NOT EXISTS races (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- Snapshot del auto tal como corrió, para que el resultado siga siendo
  -- válido incluso después de que el auto se venda o se reconstruya.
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

-- Leaderboard global: el mejor tiempo por jugador por auto.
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

-- El ledger de la economía. Cada cambio al cash de un jugador pasa por acá,
-- así que el historial es completo y un exploit se puede rastrear.
--
-- Esta es la tabla que hace que el bug "despiezar el auto y vender las
-- partes" sea detectable en producción en lugar de en un test.
CREATE TABLE IF NOT EXISTS ledger (
  id          BIGSERIAL PRIMARY KEY,
  player_id   BIGINT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- Positivo para plata que entra, negativo para plata que sale.
  amount_cents BIGINT NOT NULL,
  -- Qué lo causó: 'buy_car', 'sell_car', 'buy_part', 'sell_part',
  -- 'purse', 'pink_slips', 'adjustment'.
  reason      TEXT NOT NULL,
  -- Detalle libre: qué auto, qué parte, qué carrera.
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_player_idx ON ledger (player_id, created_at DESC);

-- Carreras de pink slips. El ganador se lleva el auto del perdedor y cada
-- parte colocada en él.
CREATE TABLE IF NOT EXISTS pink_slips (
  id            BIGSERIAL PRIMARY KEY,
  winner_id     BIGINT NOT NULL REFERENCES players (id),
  loser_id      BIGINT NOT NULL REFERENCES players (id),
  winner_car_id BIGINT NOT NULL REFERENCES owned_cars (id),
  loser_car_id  BIGINT NOT NULL REFERENCES owned_cars (id),
  -- El auto y sus partes tal como estaban cuando se resolvió la apuesta,
  -- para que la transferencia se pueda auditar.
  transferred   JSONB NOT NULL,
  settled_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- El ladder de bots. Tabla estática porque los bots son parte del diseño
-- del juego, no datos de jugadores.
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
