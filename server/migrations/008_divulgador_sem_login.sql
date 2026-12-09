-- RASTRO — divulgador sem login (2026-12).
-- Só gestores e gerentes têm conta. O divulgador recebe o link da loja e um código que a loja gera
-- (válido por algumas horas, ligado a uma campanha). Com nome + código, o percurso começa; quando o
-- código vence (ou alguém finaliza), o acesso do aparelho termina.

-- Divulgador criado pelo código: sem e-mail de verdade, sem senha, nunca entra no sistema
ALTER TABLE users ADD COLUMN IF NOT EXISTS field_only BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS field_codes (
  id           TEXT PRIMARY KEY,
  store_id     TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  campaign_id  TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  code         TEXT NOT NULL,
  created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS field_codes_code_idx ON field_codes (code, expires_at);
CREATE INDEX IF NOT EXISTS field_codes_store_idx ON field_codes (store_id, expires_at DESC);

-- Acesso de um aparelho aberto por um código (dura até o código vencer ou o percurso ser finalizado)
CREATE TABLE IF NOT EXISTS field_passes (
  id                 TEXT PRIMARY KEY,
  token_hash         TEXT NOT NULL UNIQUE,
  code_id            TEXT NOT NULL REFERENCES field_codes(id) ON DELETE CASCADE,
  store_id           TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  campaign_id        TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tracker_device_id  TEXT REFERENCES tracker_devices(id) ON DELETE SET NULL,
  session_id         TEXT REFERENCES tracking_sessions(id) ON DELETE SET NULL,
  platform           TEXT NOT NULL CHECK (platform IN ('ANDROID_APP','TRACCAR_CLIENT')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at         TIMESTAMPTZ NOT NULL,
  ended_at           TIMESTAMPTZ,
  end_reason         TEXT
);
CREATE INDEX IF NOT EXISTS field_passes_open_idx ON field_passes (expires_at) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS field_passes_store_idx ON field_passes (store_id, created_at DESC);
