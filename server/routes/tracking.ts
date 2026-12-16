import { Router } from 'express';
import { z } from 'zod';
import { pool, tx } from '../db';
import { h, HttpError, parse, clientIp, sendCsv } from '../http';
import { audit } from '../audit';
import { requireAuth, requireCapability, userOf, newId, sha256 } from '../auth/core';
import { assertStoreAccess, can, hasStoreAccess, scopeSql, storeLabel, SessionUser } from '../access';
import { getInt } from '../settings';
import { sessionTrack, scheduleCoverage, displayTrackParams } from '../services/coverage';
import { bridgeGeometries } from '../services/bridges';
import { computePasses } from '../services/passes';
import { buildTrack } from '../services/geo';
import { broadcast } from '../services/realtime';
import { emitWebhook } from '../services/webhooks';
import { insertSessionPoints } from '../services/pointIngest';
import { identifierHint, newTrackerIdentifier } from '../ingest/externalTrackers';
import { ensureSessionReport, loadSessionReport, reportIsStale, scheduleSessionReport } from '../services/trackReport';

/**
 * Rastreamento GPS.
 * Quem envia: modo campo no navegador, app Android (futuro) e equipamentos dedicados por adaptador
 * (com chave de API de escopo tracking:write). Todos usam as mesmas regras abaixo.
 */
export const trackingRouter = Router();
trackingRouter.use(requireAuth({ apiKeyScopes: ['tracking:read', 'tracking:write'] }));

export const SESSION_STATE_LABEL: Record<string, string> = {
  WAITING: 'Aguardando',
  IN_PROGRESS: 'Em andamento',
  NO_COMMUNICATION: 'Sem comunicação',
  SYNC_PENDING: 'Sincronizando',
  FINISHED: 'Concluída',
  INTERRUPTED: 'Interrompida',
};

/** Tipo de divulgação do percurso */
export const PROMOTER_KINDS = ['FOOT', 'SOUND_CAR'] as const;
export const PROMOTER_KIND_LABEL: Record<string, string> = { FOOT: 'A pé (panfletos)', SOUND_CAR: 'Carro de som' };
export const promoterKindSchema = z.enum(PROMOTER_KINDS);

export function sessionState(r: any, staleMinutes: number): keyof typeof SESSION_STATE_LABEL {
  if (r.status === 'IN_PROGRESS') {
    const ref = r.last_point_received_at ?? r.started_at;
    if (ref && Date.now() - new Date(ref).getTime() > staleMinutes * 60_000) return 'NO_COMMUNICATION';
    return 'IN_PROGRESS';
  }
  if (r.status === 'FINISHED' && r.pending_points_reported > 0) return 'SYNC_PENDING';
  return r.status;
}

export const SESSION_SQL = `
  SELECT t.*, u.name AS user_name, c.name AS campaign_name, s.name AS store_name, s.code AS store_code,
         d.name AS device_name, d.kind AS device_kind
    FROM tracking_sessions t
    JOIN users u ON u.id = t.user_id
    JOIN campaigns c ON c.id = t.campaign_id
    JOIN stores s ON s.id = t.store_id
    LEFT JOIN tracker_devices d ON d.id = t.tracker_device_id`;

export function sessionDto(r: any, stale: number) {
  const state = sessionState(r, stale);
  return {
    id: r.id, campaignId: r.campaign_id, campaignName: r.campaign_name, storeId: r.store_id, storeName: r.store_name, storeCode: r.store_code,
    userId: r.user_id, userName: r.user_name, device: r.device_name ? { name: r.device_name, kind: r.device_kind } : null,
    status: r.status, state, stateLabel: SESSION_STATE_LABEL[state],
    startedAt: r.started_at, finishedAt: r.finished_at, finishReason: r.finish_reason,
    pointsCount: r.points_count, acceptedPoints: r.accepted_points, pendingPointsReported: r.pending_points_reported,
    lastPointCapturedAt: r.last_point_captured_at, lastPointReceivedAt: r.last_point_received_at,
    lastPosition: r.last_lat === null ? null : { lat: r.last_lat, lng: r.last_lng, accuracyM: r.last_accuracy_m },
    promoterKind: r.promoter_kind ?? 'FOOT', promoterKindLabel: PROMOTER_KIND_LABEL[r.promoter_kind ?? 'FOOT'],
    avgSpeedKmh: r.avg_speed_kmh ?? null, maxSpeedKmh: r.max_speed_kmh ?? null,
  };
}

function canSeeSession(user: SessionUser, r: any) {
  if (!hasStoreAccess(user, r.store_id)) return false;
  return r.user_id === user.id || can(user.role, 'tracking.view');
}

async function loadSession(user: SessionUser, id: string) {
  const { rows } = await pool.query(`${SESSION_SQL} WHERE t.id = $1`, [id]);
  const r = rows[0];
  if (!r || !canSeeSession(user, r)) throw new HttpError(404, 'Percurso não encontrado.');
  return r;
}

// ---------------------------------------------------------------- aparelhos de coleta
trackingRouter.post('/devices/register', h(async (req, res) => {
  const user = userOf(req);
  if (user.apiKey) throw new HttpError(403, 'Equipamentos dedicados são cadastrados pela administração na tela Dispositivos.');
  const body = parse(z.object({
    kind: z.enum(['WEB_FIELD', 'ANDROID_APP']),
    installId: z.string().min(16).max(128),
    name: z.string().trim().min(1).max(80),
    appVersion: z.string().max(40).optional(),
  }), req.body);
  const hash = sha256(body.installId);
  const { rows } = await pool.query('SELECT * FROM tracker_devices WHERE kind = $1 AND install_hash = $2', [body.kind, hash]);
  if (rows[0]) {
    const d = rows[0];
    if (d.status !== 'ACTIVE') {
      await audit(req, { action: 'TRACKING_DENIED', result: 'BLOCKED', targetType: 'tracker', targetId: d.id, targetName: d.name, details: 'Aparelho bloqueado ou revogado tentou se registrar.' });
      throw new HttpError(403, 'Este aparelho está bloqueado para rastreamento. Fale com a administração.');
    }
    await pool.query('UPDATE tracker_devices SET user_id = $2, name = $3, app_version = $4, last_seen_at = NOW(), last_ip = $5 WHERE id = $1',
      [d.id, user.id, body.name, body.appVersion ?? null, clientIp(req)]);
    return res.json({ id: d.id });
  }
  const id = newId('apr');
  await pool.query(
    `INSERT INTO tracker_devices (id, user_id, kind, name, install_hash, app_version, last_seen_at, last_ip) VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7)`,
    [id, user.id, body.kind, body.name, hash, body.appVersion ?? null, clientIp(req)]
  );
  await audit(req, { action: 'TRACKER_REGISTERED', targetType: 'tracker', targetId: id, targetName: body.name,
    details: body.kind === 'WEB_FIELD' ? 'Modo campo (navegador).' : 'App Android.' });
  return res.status(201).json({ id });
}));

/** Campanhas ativas em que a pessoa é responsável (tela do modo campo) */
trackingRouter.get('/my-campaigns', h(async (req, res) => {
  const user = userOf(req);
  const { rows } = await pool.query(
    `SELECT c.id, c.name, c.status, c.start_date, c.end_date, s.id AS store_id, s.name AS store_name, s.code AS store_code,
            (SELECT COUNT(*) FROM planned_streets p WHERE p.campaign_id = c.id) AS streets
       FROM campaigns c JOIN stores s ON s.id = c.store_id
       JOIN campaign_assignments a ON a.campaign_id = c.id AND a.user_id = $1
      WHERE c.status IN ('ACTIVE','PAUSED','PLANNED') ORDER BY (c.status = 'ACTIVE') DESC, c.name`,
    [user.id]
  );
  const stale = await getInt('TRACKING_STALE_MINUTES');
  const open = await pool.query(`${SESSION_SQL} WHERE t.user_id = $1 AND t.status = 'IN_PROGRESS' ORDER BY t.started_at DESC LIMIT 1`, [user.id]);
  return res.json({
    campaigns: rows.filter((r) => hasStoreAccess(user, r.store_id)).map((r) => ({
      id: r.id, name: r.name, status: r.status, canTrack: r.status === 'ACTIVE', startDate: r.start_date, endDate: r.end_date,
      store: { id: r.store_id, name: r.store_name, code: r.store_code }, streets: Number(r.streets),
    })),
    openSession: open.rows[0] ? sessionDto(open.rows[0], stale) : null,
    traccar: await myTraccar(user.id),
  });
}));

export function traccarDto(d: any) {
  return {
    id: d.id, name: d.name, status: d.status, identifierHint: d.identifier_hint, lastSeenAt: d.last_seen_at,
    lastPositionAt: d.last_position_at, batteryPct: d.battery_pct, charging: d.charging,
  };
}

async function myTraccar(userId: string) {
  const { rows } = await pool.query(
    `SELECT * FROM tracker_devices WHERE user_id = $1 AND kind = 'TRACCAR_CLIENT' AND status <> 'REVOKED' ORDER BY created_at DESC LIMIT 1`, [userId]);
  return rows[0] ? traccarDto(rows[0]) : null;
}

/**
 * Divulgador configura o app Traccar Client no próprio celular: o RASTRO gera o identificador
 * (mostrado uma única vez; chamar de novo gera outro e o anterior para de valer).
 */
trackingRouter.post('/traccar/setup', h(async (req, res) => {
  const user = userOf(req);
  if (user.apiKey) throw new HttpError(403, 'A configuração do Traccar Client é feita pela própria pessoa, na plataforma.');
  const { rows } = await pool.query(
    `SELECT * FROM tracker_devices WHERE user_id = $1 AND kind = 'TRACCAR_CLIENT' AND status <> 'REVOKED' ORDER BY created_at DESC LIMIT 1`, [user.id]);
  const existing = rows[0];
  if (existing && existing.status !== 'ACTIVE') throw new HttpError(403, 'Seu aparelho Traccar Client está bloqueado. Fale com a administração.');
  const identifier = newTrackerIdentifier();
  let id: string;
  if (existing) {
    id = existing.id;
    await pool.query('UPDATE tracker_devices SET install_hash = $2, identifier_hint = $3 WHERE id = $1', [id, sha256(identifier), identifierHint(identifier)]);
    await audit(req, { action: 'TRACKER_IDENTIFIER_RESET', targetType: 'tracker', targetId: id, targetName: existing.name, details: 'Novo identificador do Traccar Client gerado pela própria pessoa.' });
  } else {
    id = newId('apr');
    const name = `Traccar Client de ${user.name.split(' ')[0]}`;
    await pool.query(
      `INSERT INTO tracker_devices (id, user_id, kind, name, install_hash, identifier_hint) VALUES ($1,$2,'TRACCAR_CLIENT',$3,$4,$5)`,
      [id, user.id, name, sha256(identifier), identifierHint(identifier)]
    );
    await audit(req, { action: 'TRACKER_REGISTERED', targetType: 'tracker', targetId: id, targetName: name, details: 'Traccar Client (celular).' });
  }
  return res.json({ ...(await myTraccar(user.id)), identifier });
}));

// ---------------------------------------------------------------- sessões
trackingRouter.post('/sessions', h(async (req, res) => {
  const user = userOf(req);
  if (user.apiKey && !user.apiKey.scopes.includes('tracking:write')) throw new HttpError(403, 'Esta chave não pode enviar rastreamento.');
  const body = parse(z.object({
    clientSessionId: z.string().min(8).max(100),
    campaignId: z.string(),
    trackerDeviceId: z.string(),
    startedAt: z.string().datetime({ offset: true }).optional(),
    promoterKind: promoterKindSchema.optional(),
  }), req.body);

  // Repetição do mesmo pedido (internet instável): devolve a sessão já criada
  const existing = await pool.query(`${SESSION_SQL} WHERE t.client_session_id = $1`, [body.clientSessionId]);
  if (existing.rows[0]) {
    if (existing.rows[0].user_id !== user.id) throw new HttpError(409, 'Identificador de sessão já usado.');
    return res.json(sessionDto(existing.rows[0], await getInt('TRACKING_STALE_MINUTES')));
  }

  const { rows: cr } = await pool.query(
    `SELECT c.*, EXISTS (SELECT 1 FROM campaign_assignments a WHERE a.campaign_id = c.id AND a.user_id = $2) AS assigned
       FROM campaigns c WHERE c.id = $1`,
    [body.campaignId, user.id]
  );
  const c = cr[0];
  if (!c || !hasStoreAccess(user, c.store_id)) throw new HttpError(404, 'Campanha não encontrada.');
  const scope = await storeLabel(c.store_id);
  const deny = async (msg: string) => {
    await audit(req, { action: 'TRACKING_DENIED', result: 'DENIED', targetType: 'campaign', targetId: c.id, targetName: c.name, scope, details: msg });
    throw new HttpError(403, msg);
  };
  if (!c.assigned) await deny('Você não é responsável por esta campanha.');
  if (c.status !== 'ACTIVE') await deny('Esta campanha não está ativa. O rastreamento só pode começar em campanhas ativas.');

  const { rows: dr } = await pool.query('SELECT * FROM tracker_devices WHERE id = $1', [body.trackerDeviceId]);
  const d = dr[0];
  if (!d) throw new HttpError(400, 'Aparelho não registrado. Abra o modo campo de novo.');
  if (d.status !== 'ACTIVE') await deny('Este aparelho está bloqueado para rastreamento.');
  if (d.user_id !== user.id) await deny('Este aparelho está registrado para outra pessoa.');

  const open = await pool.query(`SELECT id FROM tracking_sessions WHERE user_id = $1 AND status = 'IN_PROGRESS'`, [user.id]);
  if (open.rows[0]) throw new HttpError(409, 'Você já tem um rastreamento em andamento. Encerre-o antes de começar outro.', 'SESSION_OPEN');

  // Horário de início: o informado pelo aparelho (se plausível) ou o do servidor
  let startedAt = new Date();
  if (body.startedAt) {
    const t = new Date(body.startedAt);
    if (t.getTime() <= Date.now() + 5 * 60_000 && t.getTime() >= Date.now() - 24 * 3600_000) startedAt = t;
  }
  const dto = await createSession(req, { userId: user.id, clientSessionId: body.clientSessionId, campaign: c, device: d, scope, startedAt, promoterKind: body.promoterKind });
  return res.status(201).json(dto);
}));

/** Kinds de aparelho que mandam as posições sozinhos (sem a página do RASTRO aberta) */
const EXTERNAL_KINDS = ['TRACCAR_CLIENT', 'GPS_DEVICE'];

async function createSession(req: any, o: { userId: string; clientSessionId: string; campaign: any; device: any; scope: string; startedAt: Date; startedBy?: string; promoterKind?: string }) {
  const { campaign: c, device: d } = o;
  const id = newId('ses');
  await tx(async (db) => {
    await db.query(
      `INSERT INTO tracking_sessions (id, client_session_id, campaign_id, store_id, user_id, tracker_device_id, status, started_at, promoter_kind)
       VALUES ($1,$2,$3,$4,$5,$6,'IN_PROGRESS',$7,$8)`,
      [id, o.clientSessionId, c.id, c.store_id, o.userId, d.id, o.startedAt, o.promoterKind ?? 'FOOT']
    );
    // Aparelho externo: "última comunicação" é só quando ele mesmo envia posições
    if (!EXTERNAL_KINDS.includes(d.kind)) await db.query('UPDATE tracker_devices SET last_seen_at = NOW(), last_ip = $2 WHERE id = $1', [d.id, clientIp(req)]);
    await audit(req, { action: 'TRACKING_STARTED', targetType: 'session', targetId: id, targetName: c.name, scope: o.scope,
      details: `Aparelho: ${d.name}.${o.startedBy ? ` Iniciado por ${o.startedBy}.` : ''}` }, db);
  });
  const { rows } = await pool.query(`${SESSION_SQL} WHERE t.id = $1`, [id]);
  const dto = sessionDto(rows[0], await getInt('TRACKING_STALE_MINUTES'));
  broadcast('tracking', { type: 'session', session: dto }, c.store_id, (u) => can(u.role, 'tracking.view') || u.id === o.userId);
  emitWebhook('tracking.session.started', { sessionId: id, campaignId: c.id, storeId: c.store_id, startedAt: o.startedAt });
  return dto;
}

/**
 * Gestão inicia o percurso de um divulgador que usa o Traccar Client (ou um rastreador), sem ele precisar
 * abrir o RASTRO. As posições passam a ser gravadas a partir de agora.
 */
trackingRouter.post('/sessions/start-for', requireCapability('campaigns.manage'), h(async (req, res) => {
  const user = userOf(req);
  if (user.apiKey) throw new HttpError(403, 'Use a plataforma para iniciar o percurso de outra pessoa.');
  const body = parse(z.object({ campaignId: z.string(), trackerDeviceId: z.string(), promoterKind: promoterKindSchema.optional() }), req.body);
  const { rows: dr } = await pool.query('SELECT * FROM tracker_devices WHERE id = $1', [body.trackerDeviceId]);
  const d = dr[0];
  if (!d || !EXTERNAL_KINDS.includes(d.kind) || !d.user_id) throw new HttpError(400, 'Escolha um aparelho Traccar Client ou rastreador vinculado a um divulgador.');
  const { rows: cr } = await pool.query(
    `SELECT c.*, EXISTS (SELECT 1 FROM campaign_assignments a WHERE a.campaign_id = c.id AND a.user_id = $2) AS assigned
       FROM campaigns c WHERE c.id = $1`,
    [body.campaignId, d.user_id]
  );
  const c = cr[0];
  if (!c || !hasStoreAccess(user, c.store_id)) throw new HttpError(404, 'Campanha não encontrada.');
  const scope = await storeLabel(c.store_id);
  const deny = async (msg: string) => {
    await audit(req, { action: 'TRACKING_DENIED', result: 'DENIED', targetType: 'campaign', targetId: c.id, targetName: c.name, scope, details: msg });
    throw new HttpError(403, msg);
  };
  if (!c.assigned) await deny('A pessoa deste aparelho não é responsável por esta campanha.');
  if (c.status !== 'ACTIVE') await deny('Esta campanha não está ativa. O percurso só pode começar em campanhas ativas.');
  if (d.status !== 'ACTIVE') await deny('Este aparelho está bloqueado para rastreamento.');
  const open = await pool.query(`SELECT id FROM tracking_sessions WHERE user_id = $1 AND status = 'IN_PROGRESS'`, [d.user_id]);
  if (open.rows[0]) throw new HttpError(409, 'Esta pessoa já tem um percurso em andamento. Finalize-o antes de começar outro.', 'SESSION_OPEN');
  const dto = await createSession(req, {
    userId: d.user_id, clientSessionId: newId('csid'), campaign: c, device: d, scope, startedAt: new Date(), startedBy: user.auditName,
    promoterKind: body.promoterKind,
  });
  return res.status(201).json(dto);
}));

/** Responsáveis da campanha que usam Traccar Client ou rastreador: a gestão inicia e finaliza o percurso por eles */
trackingRouter.get('/external-trackers', requireCapability('campaigns.manage'), h(async (req, res) => {
  const user = userOf(req);
  const campaignId = String(req.query.campaignId ?? '');
  const { rows: cr } = await pool.query('SELECT id, store_id FROM campaigns WHERE id = $1', [campaignId]);
  if (!cr[0] || !hasStoreAccess(user, cr[0].store_id)) throw new HttpError(404, 'Campanha não encontrada.');
  const { rows } = await pool.query(
    `SELECT d.*, u.name AS user_name,
            (SELECT t.id FROM tracking_sessions t WHERE t.user_id = d.user_id AND t.status = 'IN_PROGRESS' ORDER BY t.started_at DESC LIMIT 1) AS open_session_id,
            (SELECT t.campaign_id FROM tracking_sessions t WHERE t.user_id = d.user_id AND t.status = 'IN_PROGRESS' ORDER BY t.started_at DESC LIMIT 1) AS open_campaign_id
       FROM tracker_devices d
       JOIN campaign_assignments a ON a.user_id = d.user_id AND a.campaign_id = $1
       JOIN users u ON u.id = d.user_id
      WHERE d.kind IN ('TRACCAR_CLIENT','GPS_DEVICE') AND d.status = 'ACTIVE'
      ORDER BY u.name, d.created_at DESC`,
    [campaignId]
  );
  return res.json(rows.map((d) => ({
    ...traccarDto(d), kind: d.kind, userId: d.user_id, userName: d.user_name,
    openSessionId: d.open_session_id, openInThisCampaign: d.open_campaign_id === campaignId,
  })));
}));

const PointInput = z.object({
  id: z.string().min(1).max(100),
  lat: z.number(),
  lng: z.number(),
  accuracy: z.number().nullable().optional(),
  altitude: z.number().nullable().optional(),
  speed: z.number().nullable().optional(),
  heading: z.number().nullable().optional(),
  capturedAt: z.string().datetime({ offset: true }),
});

/** Recebe um lote de pontos. Repetições do mesmo ponto (mesmo id) são ignoradas. */
trackingRouter.post('/sessions/:id/points', h(async (req, res) => {
  const user = userOf(req);
  if (user.apiKey && !user.apiKey.scopes.includes('tracking:write')) throw new HttpError(403, 'Esta chave não pode enviar rastreamento.');
  const { points, pendingPoints } = parse(z.object({
    points: z.array(PointInput).max(500, 'Envie no máximo 500 pontos por vez.'),
    pendingPoints: z.number().int().min(0).max(1_000_000).optional(),
  }), req.body);
  const { rows: sr } = await pool.query('SELECT * FROM tracking_sessions WHERE id = $1', [req.params.id]);
  const s = sr[0];
  if (!s || s.user_id !== user.id) throw new HttpError(404, 'Sessão de rastreamento não encontrada.');
  if (s.status === 'WAITING') throw new HttpError(409, 'Esta sessão ainda não começou.');
  const { rows: dr } = await pool.query('SELECT status FROM tracker_devices WHERE id = $1', [s.tracker_device_id]);
  if (dr[0] && dr[0].status !== 'ACTIVE') {
    await audit(req, { action: 'TRACKING_DENIED', result: 'BLOCKED', targetType: 'session', targetId: s.id, details: 'Pontos recusados: aparelho bloqueado.' });
    throw new HttpError(403, 'Este aparelho está bloqueado para rastreamento.');
  }

  const r = await insertSessionPoints(s, points.map((p) => ({ ...p, capturedAt: new Date(p.capturedAt) })), pendingPoints);
  await pool.query('UPDATE tracker_devices SET last_seen_at = NOW(), last_ip = $2 WHERE id = $1', [s.tracker_device_id, clientIp(req)]).catch(() => {});
  return res.json({ received: points.length, ...r });
}));

trackingRouter.post('/sessions/:id/finish', h(async (req, res) => {
  const user = userOf(req);
  const body = parse(z.object({
    reason: z.enum(['USER', 'INTERRUPTED']).default('USER'),
    note: z.string().max(300).optional(),
    pendingPoints: z.number().int().min(0).max(1_000_000).optional(),
    finishedAt: z.string().datetime({ offset: true }).optional(),
  }), req.body ?? {});
  const { rows: sr } = await pool.query('SELECT * FROM tracking_sessions WHERE id = $1', [req.params.id]);
  const s = sr[0];
  // A própria pessoa encerra; gestores com acesso à loja também podem encerrar uma sessão esquecida
  const manager = s && can(user.role, 'campaigns.manage') && hasStoreAccess(user, s.store_id);
  if (!s || (s.user_id !== user.id && !manager)) throw new HttpError(404, 'Sessão de rastreamento não encontrada.');
  if (s.status !== 'IN_PROGRESS') return res.json({ ok: true, alreadyFinished: true });
  const status = body.reason === 'INTERRUPTED' ? 'INTERRUPTED' : 'FINISHED';
  let finishedAt = new Date();
  if (body.finishedAt) {
    const t = new Date(body.finishedAt);
    if (t.getTime() <= Date.now() + 5 * 60_000 && t >= new Date(s.started_at)) finishedAt = t;
  }
  const reasonText = s.user_id !== user.id
    ? `Encerrada por ${user.auditName}${body.note ? `: ${body.note}` : ''}`
    : body.note || (status === 'INTERRUPTED' ? 'Interrompida no aparelho' : 'Encerrada pela pessoa');
  await tx(async (db) => {
    await db.query(
      `UPDATE tracking_sessions SET status = $2, finished_at = $3, finish_reason = $4, pending_points_reported = COALESCE($5, pending_points_reported) WHERE id = $1`,
      [s.id, status, finishedAt, reasonText.slice(0, 300), body.pendingPoints ?? null]
    );
    await audit(req, { action: status === 'FINISHED' ? 'TRACKING_FINISHED' : 'TRACKING_INTERRUPTED', targetType: 'session', targetId: s.id,
      scope: await storeLabel(s.store_id, db), details: reasonText }, db);
  });
  scheduleCoverage(s.campaign_id);
  scheduleSessionReport(s.id);
  const stale = await getInt('TRACKING_STALE_MINUTES');
  const { rows } = await pool.query(`${SESSION_SQL} WHERE t.id = $1`, [s.id]);
  const dto = sessionDto(rows[0], stale);
  broadcast('tracking', { type: 'session', session: dto }, s.store_id, (u) => can(u.role, 'tracking.view') || u.id === s.user_id);
  emitWebhook('tracking.session.finished', { sessionId: s.id, campaignId: s.campaign_id, storeId: s.store_id, status, finishedAt });
  return res.json(dto);
}));

// ---------------------------------------------------------------- consultas
function sessionFilters(user: SessionUser, q: any, params: unknown[]) {
  let where = scopeSql(user, 't.store_id', params);
  if (!can(user.role, 'tracking.view')) { params.push(user.id); where += ` AND t.user_id = $${params.length}`; }
  if (q.storeId) { assertStoreAccess(user, String(q.storeId)); params.push(String(q.storeId)); where += ` AND t.store_id = $${params.length}`; }
  if (q.storeIds) {
    const ids = String(q.storeIds).split(',').filter(Boolean);
    ids.forEach((id) => assertStoreAccess(user, id));
    params.push(ids); where += ` AND t.store_id = ANY($${params.length}::text[])`;
  }
  if (q.campaignId) { params.push(String(q.campaignId)); where += ` AND t.campaign_id = $${params.length}`; }
  if (q.userId) { params.push(String(q.userId)); where += ` AND t.user_id = $${params.length}`; }
  if (q.from && /^\d{4}-\d{2}-\d{2}/.test(String(q.from))) { params.push(String(q.from)); where += ` AND t.started_at >= $${params.length}::date`; }
  if (q.to && /^\d{4}-\d{2}-\d{2}/.test(String(q.to))) { params.push(String(q.to)); where += ` AND t.started_at < ($${params.length}::date + 1)`; }
  if (q.status && ['IN_PROGRESS', 'FINISHED', 'INTERRUPTED', 'WAITING'].includes(String(q.status))) {
    params.push(String(q.status)); where += ` AND t.status = $${params.length}`;
  }
  return where;
}

trackingRouter.get('/sessions', h(async (req, res) => {
  const user = userOf(req);
  const params: unknown[] = [];
  const where = sessionFilters(user, req.query, params);
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? ''), 10) || 200, 1), 1000);
  const { rows } = await pool.query(`${SESSION_SQL} WHERE ${where} ORDER BY t.started_at DESC NULLS LAST LIMIT ${limit}`, params);
  const stale = await getInt('TRACKING_STALE_MINUTES');
  return res.json(rows.map((r) => sessionDto(r, stale)));
}));

/** Agrupa as linhas por número de passagens (uma camada de cor por nível) */
function byPassLevel(runs: { coords: [number, number][]; passes: number }[]): [number, [number, number][][]][] {
  const m = new Map<number, [number, number][][]>();
  for (const r of runs) (m.get(r.passes) ?? m.set(r.passes, []).get(r.passes)!).push(r.coords);
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

trackingRouter.get('/sessions/:id', h(async (req, res) => {
  const user = userOf(req);
  const r = await loadSession(user, req.params.id);
  const params = await displayTrackParams();
  const track = await sessionTrack(r.id, params);
  const { rows: rejectedRows } = await pool.query(
    `SELECT reject_reason, COUNT(*)::int AS n FROM gps_points WHERE session_id = $1 AND NOT accepted GROUP BY reject_reason`, [r.id]
  );
  const { rows: acc } = await pool.query(
    `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY accuracy_m) AS median, MIN(captured_at) AS first, MAX(captured_at) AS last,
            AVG(EXTRACT(EPOCH FROM (received_at - captured_at))) AS avg_delay_s
       FROM gps_points WHERE session_id = $1 AND accepted`, [r.id]
  );
  if (r.user_id !== user.id) {
    // Percurso de outra pessoa é dado pessoal (LGPD): a consulta fica registrada
    await audit(req, { action: 'SESSION_VIEWED', targetType: 'session', targetId: r.id, targetName: `${r.user_name} — ${r.campaign_name}`, scope: `${r.store_name} (${r.store_code})` });
  }
  return res.json({
    ...sessionDto(r, await getInt('TRACKING_STALE_MINUTES')),
    track: {
      segments: track.segments,
      // Mesmos trechos, separados por quantas vezes a pessoa passou por eles neste percurso
      passes: byPassLevel(computePasses([{ sessionId: r.id, segments: track.segments, times: track.times }]).get(r.id) ?? [])
        .map(([level, lines]) => ({ passes: level, lines })),
      distanceM: Math.round(track.distanceM),
      validPoints: track.validPoints,
      totalPoints: track.totalPoints,
      gaps: track.gaps,
      // Trechos sem sinal de GPS ligados pelo caminho mais provável nas ruas (estimados, tracejados no mapa)
      estimated: (await bridgeGeometries(track.bridges)).map((g, i) => ({
        coordinates: g.coordinates, method: g.method, meters: Math.round(track.bridges[i].meters), seconds: Math.round(track.bridges[i].seconds),
      })),
      discarded: track.discarded,
      rejectedByReason: rejectedRows.map((x) => ({ reason: x.reject_reason, count: x.n })),
      medianAccuracyM: acc[0]?.median === null || acc[0]?.median === undefined ? null : Math.round(acc[0].median),
      firstPointAt: acc[0]?.first ?? null,
      lastPointAt: acc[0]?.last ?? null,
      avgSyncDelaySeconds: acc[0]?.avg_delay_s === null || acc[0]?.avg_delay_s === undefined ? null : Math.round(Number(acc[0].avg_delay_s)),
      params,
    },
  });
}));

/**
 * Relatório do trecho: velocidade (onde acelerou e onde desacelerou) e ruas em sequência.
 * Calculado e gravado no banco; recalcula quando chegam pontos novos.
 */
trackingRouter.get('/sessions/:id/report', h(async (req, res) => {
  const user = userOf(req);
  const r = await loadSession(user, req.params.id);
  if (reportIsStale(r) || req.query.refresh === '1') {
    try { await ensureSessionReport(r.id); }
    catch (err: any) { console.error('[RELATÓRIO]', r.id, err?.message); if (!r.report_computed_at) throw new HttpError(503, 'Não foi possível montar o relatório agora. Tente de novo em alguns minutos.'); }
  }
  return res.json(await loadSessionReport(r.id));
}));

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Relatório do trecho em CSV: ruas em sequência e trechos de velocidade */
trackingRouter.get('/sessions/:id/report.csv', requireCapability('tracking.view'), h(async (req, res) => {
  const user = userOf(req);
  const r = await loadSession(user, req.params.id);
  if (reportIsStale(r)) await ensureSessionReport(r.id).catch(() => {});
  const rep = await loadSessionReport(r.id);
  const what = req.query.type === 'speed' ? 'speed' : 'streets';
  if (what === 'streets') {
    return sendCsv(res, `ruas-${r.id}.csv`,
      ['ordem', 'rua', 'tipo_via', 'inicio', 'fim', 'distancia_m', 'velocidade_media_kmh', 'velocidade_maxima_kmh'],
      rep.streets.map((v) => [v.seq, v.name ?? 'Fora das ruas do mapa', v.highway ?? '', hhmm(v.startedAt), hhmm(v.endedAt), v.distanceM, v.avgKmh ?? '', v.maxKmh ?? '']));
  }
  return sendCsv(res, `velocidade-${r.id}.csv`,
    ['ordem', 'faixa', 'mudanca', 'inicio', 'fim', 'rua', 'distancia_m', 'velocidade_media_kmh', 'velocidade_maxima_kmh', 'lat', 'lng'],
    rep.speedRuns.map((x) => [x.seq, x.label, x.change === 'UP' ? 'acelerou' : x.change === 'DOWN' ? 'desacelerou' : '', hhmm(x.startedAt), hhmm(x.endedAt),
      x.street ?? '', x.distanceM, x.avgKmh ?? '', x.maxKmh ?? '', x.coordinates[0][1], x.coordinates[0][0]]));
}));

/** A gestão corrige o tipo de divulgação de um percurso (a pé ou carro de som) */
trackingRouter.patch('/sessions/:id/kind', requireCapability('campaigns.manage'), h(async (req, res) => {
  const user = userOf(req);
  const body = parse(z.object({ promoterKind: promoterKindSchema }), req.body);
  const r = await loadSession(user, req.params.id);
  if (r.promoter_kind !== body.promoterKind) {
    await pool.query('UPDATE tracking_sessions SET promoter_kind = $2 WHERE id = $1', [r.id, body.promoterKind]);
    await audit(req, { action: 'SESSION_KIND_CHANGED', targetType: 'session', targetId: r.id, targetName: `${r.user_name} — ${r.campaign_name}`,
      scope: `${r.store_name} (${r.store_code})`, details: `${PROMOTER_KIND_LABEL[r.promoter_kind]} → ${PROMOTER_KIND_LABEL[body.promoterKind]}` });
    scheduleCoverage(r.campaign_id);
  }
  const { rows } = await pool.query(`${SESSION_SQL} WHERE t.id = $1`, [r.id]);
  return res.json(sessionDto(rows[0], await getInt('TRACKING_STALE_MINUTES')));
}));

/** Pontos brutos de uma sessão (para auditoria/reprocessamento), em CSV */
trackingRouter.get('/sessions/:id/points.csv', requireCapability('tracking.view'), h(async (req, res) => {
  const user = userOf(req);
  const r = await loadSession(user, req.params.id);
  const { rows } = await pool.query(
    `SELECT client_point_id, lat, lng, accuracy_m, speed_mps, captured_at, received_at, accepted, reject_reason FROM gps_points WHERE session_id = $1 ORDER BY captured_at, id`,
    [r.id]
  );
  await audit(req, { action: 'REPORT_EXPORTED', targetType: 'session', targetId: r.id, targetName: `Pontos GPS — ${r.user_name}`, scope: `${r.store_name} (${r.store_code})`, details: `${rows.length} ponto(s).` });
  sendCsv(res, `pontos-${r.id}.csv`, ['id_ponto', 'latitude', 'longitude', 'precisao_m', 'velocidade_m_s', 'capturado_em', 'recebido_em', 'aceito', 'motivo_recusa'],
    rows.map((p) => [p.client_point_id, p.lat, p.lng, p.accuracy_m, p.speed_mps, new Date(p.captured_at).toISOString(), new Date(p.received_at).toISOString(), p.accepted ? 'sim' : 'não', p.reject_reason]));
}));

/** Rastreamentos em andamento (mapa ao vivo) */
trackingRouter.get('/live', h(async (req, res) => {
  const user = userOf(req);
  const params: unknown[] = [];
  const where = sessionFilters(user, { ...req.query, status: 'IN_PROGRESS' }, params);
  const { rows } = await pool.query(`${SESSION_SQL} WHERE ${where} ORDER BY t.started_at DESC LIMIT 500`, params);
  const stale = await getInt('TRACKING_STALE_MINUTES');
  return res.json(rows.map((r) => sessionDto(r, stale)));
}));

/** Percursos para a camada "Percursos realizados" do mapa (trechos contínuos, sem ligar falhas de sinal) */
const routeViewAudit = new Map<string, number>();
trackingRouter.get('/routes', requireCapability('tracking.view'), h(async (req, res) => {
  const user = userOf(req);
  const params: unknown[] = [];
  const where = sessionFilters(user, req.query, params);
  // Sem período, os mapas mostram todos os percursos: até os 500 mais recentes
  const { rows } = await pool.query(`${SESSION_SQL} WHERE ${where} ORDER BY t.started_at DESC LIMIT 500`, params);
  const tp = await displayTrackParams();
  const ids = rows.map((r) => r.id);
  const { rows: pts } = ids.length
    ? await pool.query(`SELECT session_id, lat, lng, accuracy_m, captured_at, accepted FROM gps_points WHERE session_id = ANY($1::text[]) ORDER BY session_id, captured_at, id`, [ids])
    : { rows: [] as any[] };
  const bySession = new Map<string, any[]>();
  for (const p of pts) (bySession.get(p.session_id) ?? bySession.set(p.session_id, []).get(p.session_id)!).push(p);
  const stale = await getInt('TRACKING_STALE_MINUTES');
  const tracks = rows.map((r) => ({ r, t: buildTrack(bySession.get(r.id) ?? [], tp) }));
  // Trechos sem sinal: geometria já calculada pelas ruas (ou linha reta enquanto calcula, em segundo plano)
  const allBridges = tracks.flatMap(({ t }) => t.bridges);
  const bridgeGeoms = await bridgeGeometries(allBridges);
  let bi = 0;
  // Quantas vezes cada trecho foi percorrido, somando todos os percursos mostrados (amarelo → vermelho)
  const passes = computePasses(tracks.map(({ r, t }) => ({ sessionId: r.id, segments: t.segments, times: t.times })));
  const features = tracks.flatMap(({ r, t }) => {
    const estimated = t.bridges.map(() => bridgeGeoms[bi++]);
    if (!t.segments.length) return [];
    const properties = {
      sessionId: r.id, campaignId: r.campaign_id, campaignName: r.campaign_name, storeId: r.store_id, storeName: r.store_name,
      userName: r.user_name, startedAt: r.started_at, finishedAt: r.finished_at, state: sessionState(r, stale),
      distanceM: Math.round(t.distanceM),
    };
    return [
      ...byPassLevel(passes.get(r.id) ?? []).map(([level, lines]) => ({
        type: 'Feature', geometry: { type: 'MultiLineString', coordinates: lines }, properties: { ...properties, passes: level },
      })),
      ...(estimated.length ? [{
        type: 'Feature',
        geometry: { type: 'MultiLineString', coordinates: estimated.map((g) => g.coordinates) },
        properties: { ...properties, estimated: true, estimatedCount: estimated.length },
      }] : []),
    ];
  });
  // Consulta de percursos (dados de localização de pessoas) registrada no máximo a cada 30 min por pessoa
  const last = routeViewAudit.get(user.id) ?? 0;
  if (Date.now() - last > 30 * 60_000 && features.length) {
    routeViewAudit.set(user.id, Date.now());
    await audit(req, { action: 'SESSION_VIEWED', targetType: 'routes', targetName: 'Camada de percursos do mapa', details: `${new Set(features.map((f: any) => f.properties.sessionId)).size} percurso(s) exibidos.` });
  }
  return res.json({ type: 'FeatureCollection', features, truncated: rows.length === 200 });
}));

/** Sessões esquecidas abertas: depois de 12 h sem nenhum ponto, ficam como "Interrompida" */
export function startStaleSessionJob() {
  const run = async () => {
    try {
      const { rows } = await pool.query(
        `UPDATE tracking_sessions SET status = 'INTERRUPTED', finished_at = COALESCE(last_point_captured_at, started_at),
            finish_reason = 'Interrompida automaticamente: mais de 12 horas sem comunicação'
          WHERE status = 'IN_PROGRESS' AND COALESCE(last_point_received_at, started_at) < NOW() - INTERVAL '12 hours'
          RETURNING id, campaign_id`
      );
      for (const r of rows) scheduleCoverage(r.campaign_id);
    } catch (err) {
      console.error('[RASTREAMENTO] Falha ao encerrar sessões paradas:', (err as Error).message);
    }
  };
  setTimeout(run, 30_000).unref?.();
  setInterval(run, 15 * 60_000).unref?.();
}
