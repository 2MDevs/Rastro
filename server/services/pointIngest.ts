import { tx } from '../db';
import { can } from '../access';
import { scheduleCoverage } from './coverage';
import { broadcast } from './realtime';

/** Uma posição já no formato do RASTRO (qualquer origem: navegador, app Android, Traccar Client, rastreador) */
export interface IncomingPoint {
  id: string;                 // identificador estável da posição (repetir não duplica)
  lat: number;
  lng: number;
  accuracy?: number | null;   // metros
  altitude?: number | null;   // metros
  speed?: number | null;      // m/s
  heading?: number | null;    // graus
  capturedAt: Date;
}

export interface SessionRow {
  id: string; campaign_id: string; store_id: string; user_id: string; status: string;
  started_at: Date | string; finished_at: Date | string | null;
}

/**
 * Grava posições numa sessão com as regras de sempre: coordenadas impossíveis e horários fora da sessão
 * ficam guardados como recusados (com o motivo), repetições são ignoradas, a última posição vai para o mapa ao vivo.
 */
export async function insertSessionPoints(s: SessionRow, points: IncomingPoint[], pendingPoints?: number) {
  const now = Date.now();
  const startMs = new Date(s.started_at).getTime();
  const endMs = s.finished_at ? new Date(s.finished_at).getTime() : null;
  let inserted = 0, rejected = 0;
  type Newest = { t: number; lat: number; lng: number; acc: number | null };
  let newest: Newest | null = null;
  await tx(async (db) => {
    for (const p of points) {
      const t = p.capturedAt.getTime();
      let reason: string | null = null;
      if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) || (p.lat === 0 && p.lng === 0)) reason = 'Coordenada inválida';
      else if (!Number.isFinite(t)) reason = 'Horário inválido';
      else if (t > now + 5 * 60_000) reason = 'Horário no futuro';
      else if (t < startMs - 10 * 60_000) reason = 'Antes do início da sessão';
      else if (endMs !== null && t > endMs + 2 * 60_000) reason = 'Depois do encerramento da sessão';
      const acc = p.accuracy !== null && p.accuracy !== undefined && p.accuracy >= 0 ? Math.min(p.accuracy, 1e6) : null;
      const lat = Number.isFinite(p.lat) ? Math.max(-90, Math.min(90, p.lat)) : 0;
      const lng = Number.isFinite(p.lng) ? Math.max(-180, Math.min(180, p.lng)) : 0;
      const r = await db.query(
        `INSERT INTO gps_points (session_id, client_point_id, lat, lng, accuracy_m, altitude_m, speed_mps, heading_deg, captured_at, accepted, reject_reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (session_id, client_point_id) DO NOTHING`,
        [s.id, p.id, lat, lng, acc, p.altitude ?? null, p.speed ?? null, p.heading ?? null, Number.isFinite(t) ? new Date(t) : new Date(now), reason === null, reason]
      );
      if (r.rowCount) {
        inserted++;
        if (reason) rejected++;
        else if (!newest || t > newest.t) newest = { t, lat, lng, acc };
      }
    }
    if (inserted || pendingPoints !== undefined) {
      await db.query(
        `UPDATE tracking_sessions SET
           points_count = points_count + $2, accepted_points = accepted_points + $3,
           last_point_received_at = CASE WHEN $2 > 0 THEN NOW() ELSE last_point_received_at END,
           last_point_captured_at = CASE WHEN $4::timestamptz IS NOT NULL AND ($4::timestamptz > last_point_captured_at OR last_point_captured_at IS NULL) THEN $4::timestamptz ELSE last_point_captured_at END,
           last_lat = CASE WHEN $4::timestamptz IS NOT NULL AND ($4::timestamptz >= last_point_captured_at OR last_point_captured_at IS NULL) THEN $5 ELSE last_lat END,
           last_lng = CASE WHEN $4::timestamptz IS NOT NULL AND ($4::timestamptz >= last_point_captured_at OR last_point_captured_at IS NULL) THEN $6 ELSE last_lng END,
           last_accuracy_m = CASE WHEN $4::timestamptz IS NOT NULL AND ($4::timestamptz >= last_point_captured_at OR last_point_captured_at IS NULL) THEN $7 ELSE last_accuracy_m END,
           pending_points_reported = CASE WHEN $8::int IS NOT NULL THEN $8 ELSE GREATEST(0, pending_points_reported - $2) END
         WHERE id = $1`,
        [s.id, inserted, inserted - rejected, newest ? new Date(newest.t) : null, newest?.lat ?? null, newest?.lng ?? null, newest?.acc ?? null,
          pendingPoints ?? null]
      );
    }
  });

  const last = newest as Newest | null; // atribuído dentro da transação
  if (last) {
    broadcast('tracking', {
      type: 'position', sessionId: s.id, campaignId: s.campaign_id, userId: s.user_id,
      position: { lat: last.lat, lng: last.lng, accuracyM: last.acc, capturedAt: new Date(last.t).toISOString() },
    }, s.store_id, (u) => can(u.role, 'tracking.view') || u.id === s.user_id);
  }
  if (inserted && s.status !== 'IN_PROGRESS') scheduleCoverage(s.campaign_id); // pontos que chegaram depois do fim
  return { inserted, rejected, duplicates: points.length - inserted };
}
