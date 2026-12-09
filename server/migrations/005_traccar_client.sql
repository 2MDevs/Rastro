-- Rastreamento pelo app gratuito Traccar Client (iPhone e Android), protocolo OsmAnd por HTTP.
-- O celular envia o GPS o tempo todo para o RASTRO; só as posições entre "Iniciar percurso" e
-- "Finalizar percurso" são guardadas. O resto é descartado sem gravar.

ALTER TABLE tracker_devices DROP CONSTRAINT IF EXISTS tracker_devices_kind_check;
ALTER TABLE tracker_devices ADD CONSTRAINT tracker_devices_kind_check
  CHECK (kind IN ('WEB_FIELD','ANDROID_APP','GPS_DEVICE','TRACCAR_CLIENT'));

-- Últimos caracteres do identificador (para conferir na tela sem guardar o identificador em texto)
ALTER TABLE tracker_devices ADD COLUMN IF NOT EXISTS identifier_hint   TEXT,
                            ADD COLUMN IF NOT EXISTS battery_pct       REAL,
                            ADD COLUMN IF NOT EXISTS charging          BOOLEAN,
                            ADD COLUMN IF NOT EXISTS last_position_at  TIMESTAMPTZ,
                            ADD COLUMN IF NOT EXISTS ignored_positions INT NOT NULL DEFAULT 0;
