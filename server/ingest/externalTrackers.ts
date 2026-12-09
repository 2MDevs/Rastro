import crypto from 'node:crypto';
import { pool } from '../db';
import { sha256 } from '../auth/core';
import { insertSessionPoints, type SessionRow } from '../services/pointIngest';
import type { ExternalPosition, ExternalTrackerKind } from './types';

/** Sem letras e números que se confundem (O/0, I/1): fácil de digitar no celular */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Identificador aleatório para o app (12 caracteres, ~60 bits): funciona como a "senha" do aparelho */
export function newTrackerIdentifier(): string {
  const bytes = crypto.randomBytes(12);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export const identifierHint = (identifier: string) => identifier.slice(-4);

export type IngestResult =
  | { status: 'UNKNOWN_DEVICE' }
  | { status: 'BLOCKED'; deviceId: string }
  | { status: 'OK'; deviceId: string; received: number; accepted: number; ignored: number; duplicates: number; rejected: number };

/**
 * Recebe posições de um aparelho externo e grava só as que caem dentro de um percurso dele
 * (entre "Iniciar percurso" e "Finalizar percurso"). Posições fora de percurso são descartadas sem gravar:
 * o app manda o GPS o tempo todo, mas o RASTRO só guarda durante o trabalho.
 * Posições que chegam atrasadas (celular sem internet) entram no percurso certo pelo horário de captura.
 */
export async function ingestExternalPositions(kind: ExternalTrackerKind, identifier: string, positions: ExternalPosition[], ip: string): Promise<IngestResult> {
  const { rows: dr } = await pool.query('SELECT id, status FROM tracker_devices WHERE kind = $1 AND install_hash = $2', [kind, sha256(identifier)]);
  const d = dr[0];
  if (!d) return { status: 'UNKNOWN_DEVICE' };
  if (d.status !== 'ACTIVE') return { status: 'BLOCKED', deviceId: d.id };

  const valid = positions.filter((p) => p.valid && Number.isFinite(p.capturedAt.getTime()));
  const bySession = new Map<string, { s: SessionRow; points: ExternalPosition[] }>();
  let ignored = positions.length - valid.length;
  if (valid.length) {
    const times = valid.map((p) => p.capturedAt.getTime());
    const { rows: sessions } = await pool.query(
      `SELECT * FROM tracking_sessions
        WHERE tracker_device_id = $1 AND started_at <= $3
          AND (status = 'IN_PROGRESS' OR finished_at >= $2)
        ORDER BY started_at DESC`,
      [d.id, new Date(Math.min(...times)), new Date(Math.max(...times))]
    );
    for (const p of valid) {
      const t = p.capturedAt.getTime();
      const s = sessions.find((x) => new Date(x.started_at).getTime() <= t
        && (x.status === 'IN_PROGRESS' || (x.finished_at && new Date(x.finished_at).getTime() >= t)));
      if (!s) { ignored++; continue; }
      (bySession.get(s.id) ?? bySession.set(s.id, { s, points: [] }).get(s.id)!).points.push(p);
    }
  }

  let accepted = 0, duplicates = 0, rejected = 0;
  for (const { s, points } of bySession.values()) {
    const r = await insertSessionPoints(s, points);
    accepted += r.inserted - r.rejected; duplicates += r.duplicates; rejected += r.rejected;
  }

  // Estado do aparelho (bateria e último contato), mesmo quando nada foi gravado
  const newest = positions.reduce<ExternalPosition | null>((a, p) => (!a || p.capturedAt > a.capturedAt ? p : a), null);
  await pool.query(
    `UPDATE tracker_devices SET last_seen_at = NOW(), last_ip = $2,
        battery_pct = COALESCE($3, battery_pct), charging = COALESCE($4, charging),
        last_position_at = GREATEST(last_position_at, $5), ignored_positions = ignored_positions + $6
      WHERE id = $1`,
    [d.id, ip, newest?.battery ?? null, newest?.charging ?? null, newest?.capturedAt ?? null, ignored]
  );
  return { status: 'OK', deviceId: d.id, received: positions.length, accepted, ignored, duplicates, rejected };
}
