-- RASTRO — tipo de divulgação, velocidade do percurso e ruas em sequência (2026-12).
-- Dois tipos de divulgador: a pé (panfletos) e carro de som. O tipo vem do código que a loja gera
-- (ou de quem inicia o percurso) e fica gravado no percurso.
ALTER TABLE field_codes ADD COLUMN IF NOT EXISTS promoter_kind TEXT NOT NULL DEFAULT 'FOOT';
ALTER TABLE field_codes DROP CONSTRAINT IF EXISTS field_codes_promoter_kind_check;
ALTER TABLE field_codes ADD CONSTRAINT field_codes_promoter_kind_check CHECK (promoter_kind IN ('FOOT','SOUND_CAR'));

ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS promoter_kind TEXT NOT NULL DEFAULT 'FOOT';
ALTER TABLE tracking_sessions DROP CONSTRAINT IF EXISTS tracking_sessions_promoter_kind_check;
ALTER TABLE tracking_sessions ADD CONSTRAINT tracking_sessions_promoter_kind_check CHECK (promoter_kind IN ('FOOT','SOUND_CAR'));

-- Resumo de velocidade do percurso (recalculado pelo servidor a partir de gps_points)
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS avg_speed_kmh REAL;      -- média em movimento
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS max_speed_kmh REAL;
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS moving_seconds INT;
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS stopped_seconds INT;
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS report_points INT;       -- pontos usados no último cálculo
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS report_status TEXT;      -- OK | NO_STREETS | NO_DATA
ALTER TABLE tracking_sessions ADD COLUMN IF NOT EXISTS report_computed_at TIMESTAMPTZ;

-- Ruas por onde o divulgador passou, na ordem (Rua das Rosas, depois Rua das Flores...)
CREATE TABLE IF NOT EXISTS session_street_visits (
  session_id      TEXT NOT NULL REFERENCES tracking_sessions(id) ON DELETE CASCADE,
  seq             INT NOT NULL,
  street_name     TEXT,             -- NULL = trecho fora das ruas com nome no mapa
  osm_way_id      BIGINT,
  highway         TEXT,
  started_at      TIMESTAMPTZ NOT NULL,
  ended_at        TIMESTAMPTZ NOT NULL,
  distance_m      REAL NOT NULL,
  avg_speed_kmh   REAL,
  max_speed_kmh   REAL,
  start_lat       DOUBLE PRECISION, start_lng DOUBLE PRECISION,
  end_lat         DOUBLE PRECISION, end_lng   DOUBLE PRECISION,
  PRIMARY KEY (session_id, seq)
);
CREATE INDEX IF NOT EXISTS session_street_visits_name_idx ON session_street_visits (LOWER(street_name));

-- Trechos de velocidade parecida, na ordem: mostra onde o divulgador acelerou e onde desacelerou
CREATE TABLE IF NOT EXISTS session_speed_runs (
  session_id      TEXT NOT NULL REFERENCES tracking_sessions(id) ON DELETE CASCADE,
  seq             INT NOT NULL,
  band            TEXT NOT NULL,    -- STOPPED | UP_TO_10 | 10_20 | 20_30 | 30_50 | OVER_50
  change          TEXT,             -- UP (acelerou) | DOWN (desacelerou) | NULL no primeiro trecho
  started_at      TIMESTAMPTZ NOT NULL,
  ended_at        TIMESTAMPTZ NOT NULL,
  distance_m      REAL NOT NULL,
  avg_speed_kmh   REAL,
  max_speed_kmh   REAL,
  street_name     TEXT,             -- rua onde o trecho começou
  start_lat       DOUBLE PRECISION, start_lng DOUBLE PRECISION,
  geometry        JSONB NOT NULL,   -- linha do trecho [[lng,lat],...]
  PRIMARY KEY (session_id, seq)
);

-- Pedaços do percurso com a mesma rua e a mesma faixa de velocidade (para o mapa: velocidade em cada rua)
CREATE TABLE IF NOT EXISTS session_track_pieces (
  session_id      TEXT NOT NULL REFERENCES tracking_sessions(id) ON DELETE CASCADE,
  seq             INT NOT NULL,
  street_name     TEXT,
  highway         TEXT,
  band            TEXT NOT NULL,
  started_at      TIMESTAMPTZ NOT NULL,
  ended_at        TIMESTAMPTZ NOT NULL,
  distance_m      REAL NOT NULL,
  avg_speed_kmh   REAL,
  max_speed_kmh   REAL,
  geometry        JSONB NOT NULL,
  PRIMARY KEY (session_id, seq)
);
