import crypto from 'node:crypto';
import { Router, Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool, tx } from '../db';
import { h, HttpError, parse, clientIp, deviceLabel } from '../http';
import { audit, writeAuditRaw } from '../audit';
import { requireAuth, requireCapability, userOf, newId, sha256, randomToken, cookieOpts } from '../auth/core';
import { assertStoreAccess, can, hasStoreAccess, storeLabel } from '../access';
import { getInt } from '../settings';
import { SESSION_SQL, sessionDto, promoterKindSchema, PROMOTER_KIND_LABEL } from './tracking';
import { scheduleSessionReport } from '../services/trackReport';
import { insertSessionPoints } from '../services/pointIngest';
import { scheduleCoverage, sessionTrack, displayTrackParams } from '../services/coverage';
import { broadcast } from '../services/realtime';
import { emitWebhook } from '../services/webhooks';
import { identifierHint, newTrackerIdentifier } from '../ingest/externalTrackers';

/**
 * Divulgador sem login.
 *
 * A loja (gerente, ou a Matriz) gera um CÓDIGO de 6 números para uma campanha, válido por algumas horas.
 * O divulgador abre o link da loja (/l/<código-da-loja>) e:
 *  - Android: instala o app do RASTRO, que só pede nome + código;
 *  - iPhone: usa o app gratuito Traccar Client; a página do link pede nome + código e configura o app.
 * Com o código certo, o percurso começa na campanha do código. Ele termina quando o divulgador finaliza,
 * quando a loja finaliza/cancela o código ou quando o código vence. Depois disso nada mais é gravado e
 * o aparelho volta para a tela de nome + código.
 */
export const FIELD_COOKIE = 'rastro_campo';
const CODE_HOURS = [1, 2, 3, 4, 6, 8, 10, 12] as const;

// ---------------------------------------------------------------- utilidades
const cleanName = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

function passToken(req: Request): string | null {
  const t = String(req.headers['x-field-token'] || '').trim() || req.cookies?.[FIELD_COOKIE];
  return t || null;
}

const PASS_SQL = `
  SELECT p.*, u.name AS promoter_name, s.name AS store_name, s.code AS store_code, c.name AS campaign_name,
         t.status AS session_status, t.points_count, t.accepted_points, t.last_point_received_at, t.started_at, t.promoter_kind,
         d.kind AS device_kind, d.battery_pct, d.charging
    FROM field_passes p
    JOIN users u ON u.id = p.user_id
    JOIN stores s ON s.id = p.store_id
    JOIN campaigns c ON c.id = p.campaign_id
    LEFT JOIN tracking_sessions t ON t.id = p.session_id
    LEFT JOIN tracker_devices d ON d.id = p.tracker_device_id`;

const isOpen = (p: any) => !p.ended_at && new Date(p.expires_at).getTime() > Date.now();

function passDto(p: any) {
  return {
    id: p.id, active: isOpen(p), promoterName: p.promoter_name, platform: p.platform,
    store: { name: p.store_name, code: p.store_code }, campaign: { id: p.campaign_id, name: p.campaign_name },
    sessionId: p.session_id, startedAt: p.started_at ?? p.created_at, expiresAt: p.expires_at,
    endedAt: p.ended_at, endReason: p.end_reason,
    pointsCount: p.accepted_points ?? 0, lastPointReceivedAt: p.last_point_received_at,
    batteryPct: p.battery_pct, charging: p.charging,
    promoterKind: p.promoter_kind ?? 'FOOT',
  };
}

/**
 * Encerra o acesso do aparelho e o percurso (se ainda estiver em andamento).
 * `at`: horário do fim do percurso (o vencimento do código, ou agora).
 */
export async function endPass(passId: string, reason: string, at: Date = new Date()) {
  const ended = await tx(async (db) => {
    const { rows } = await db.query(
      `UPDATE field_passes SET ended_at = NOW(), end_reason = $2 WHERE id = $1 AND ended_at IS NULL RETURNING *`, [passId, reason]);
    const p = rows[0];
    if (!p) return null;
    if (p.session_id) {
      await db.query(
        `UPDATE tracking_sessions SET status = 'FINISHED', finished_at = GREATEST(started_at, $2::timestamptz), finish_reason = $3
          WHERE id = $1 AND status = 'IN_PROGRESS'`,
        [p.session_id, at, reason.slice(0, 300)]
      );
    }
    return p;
  });
  if (!ended?.session_id) return;
  scheduleCoverage(ended.campaign_id);
  scheduleSessionReport(ended.session_id);
  const { rows } = await pool.query(`${SESSION_SQL} WHERE t.id = $1`, [ended.session_id]);
  if (rows[0]) {
    const dto = sessionDto(rows[0], await getInt('TRACKING_STALE_MINUTES'));
    broadcast('tracking', { type: 'session', session: dto }, ended.store_id, (u) => can(u.role, 'tracking.view'));
    emitWebhook('tracking.session.finished', { sessionId: ended.session_id, campaignId: ended.campaign_id, storeId: ended.store_id, status: 'FINISHED', finishedAt: at });
  }
}

/** Fecha os acessos com código vencido (o percurso termina no horário do vencimento) */
export function startFieldPassJob() {
  const run = async () => {
    try {
      const { rows } = await pool.query(`SELECT id, expires_at FROM field_passes WHERE ended_at IS NULL AND expires_at <= NOW() LIMIT 500`);
      for (const r of rows) await endPass(r.id, 'O código da loja venceu', new Date(r.expires_at));
    } catch (err) {
      console.error('[CAMPO] Falha ao encerrar acessos vencidos:', (err as Error).message);
    }
  };
  setTimeout(run, 20_000).unref?.();
  setInterval(run, 60_000).unref?.();
}

async function loadPass(req: Request) {
  const token = passToken(req);
  if (!token) throw new HttpError(401, 'Digite seu nome e o código da loja.', 'NO_PASS');
  const { rows } = await pool.query(`${PASS_SQL} WHERE p.token_hash = $1`, [sha256(token)]);
  if (!rows[0]) throw new HttpError(401, 'Digite seu nome e o código da loja.', 'NO_PASS');
  return rows[0];
}

/** Fecha na hora um acesso que acabou de vencer (sem esperar a rotina de 1 minuto) */
async function settle(p: any) {
  if (!p.ended_at && new Date(p.expires_at).getTime() <= Date.now()) {
    await endPass(p.id, 'O código da loja venceu', new Date(p.expires_at));
    const { rows } = await pool.query(`${PASS_SQL} WHERE p.id = $1`, [p.id]);
    return rows[0];
  }
  return p;
}

// ---------------------------------------------------------------- público (aparelho do divulgador)
export const fieldRouter = Router();

const redeemLimiter = rateLimit({
  windowMs: 10 * 60_000, limit: Number(process.env.FIELD_CODE_RATE_LIMIT || 20), standardHeaders: true, legacyHeaders: false,
  message: { error: 'Muitas tentativas seguidas. Aguarde 10 minutos e tente de novo.' },
});

/** Nome da loja para a página do link (sem dados internos) */
fieldRouter.get('/store/:code', h(async (req, res) => {
  const { rows } = await pool.query(`SELECT name, code FROM stores WHERE LOWER(code) = LOWER($1) AND status = 'ACTIVE'`, [req.params.code]);
  if (!rows[0]) throw new HttpError(404, 'Loja não encontrada. Confira o link que a loja enviou.');
  return res.json({ name: rows[0].name, code: rows[0].code });
}));

fieldRouter.post('/redeem', redeemLimiter, h(async (req, res) => {
  const body = parse(z.object({
    code: z.string().trim().regex(/^\d{6}$/, 'O código tem 6 números.'),
    name: z.string().transform(cleanName).pipe(z.string().min(2, 'Digite seu nome.').max(60)),
    platform: z.enum(['ANDROID_APP', 'TRACCAR_CLIENT']),
    installId: z.string().min(16).max(128).optional(),
    traccarId: z.string().min(8).max(64).optional(),
    deviceName: z.string().trim().max(80).optional(),
    appVersion: z.string().max(40).optional(),
  }), req.body);
  if (body.platform === 'ANDROID_APP' && !body.installId) throw new HttpError(400, 'Atualize o app do RASTRO.');

  const { rows: cr } = await pool.query(
    `SELECT fc.*, c.name AS campaign_name, c.status AS campaign_status, s.name AS store_name, s.code AS store_code
       FROM field_codes fc JOIN campaigns c ON c.id = fc.campaign_id JOIN stores s ON s.id = fc.store_id
      WHERE fc.code = $1 AND fc.revoked_at IS NULL AND fc.expires_at > NOW()
      ORDER BY fc.created_at DESC LIMIT 1`,
    [body.code]
  );
  const fc = cr[0];
  if (!fc) {
    await writeAuditRaw({ id: null, name: body.name, role: 'ANONYMOUS' },
      { action: 'FIELD_CODE_DENIED', result: 'DENIED', targetType: 'field_code', details: 'Código inválido, cancelado ou vencido.' },
      { ip: clientIp(req), device: deviceLabel(req) }).catch(() => {});
    throw new HttpError(400, 'Código inválido ou vencido. Peça um código novo para a loja.', 'BAD_CODE');
  }
  if (fc.campaign_status !== 'ACTIVE') throw new HttpError(403, 'A campanha deste código não está ativa. Fale com a loja.');

  const traccarIdentifier = body.platform === 'TRACCAR_CLIENT' ? (body.traccarId ?? null) : null;
  let newIdentifier: string | null = null;
  const token = randomToken(32);

  const result = await tx(async (db) => {
    // Divulgador: mesmo nome na mesma loja = mesma pessoa (para os relatórios)
    const { rows: ur } = await db.query(
      `SELECT u.* FROM users u JOIN user_store_access a ON a.user_id = u.id AND a.store_id = $1
        WHERE u.field_only AND u.role = 'PROMOTER' AND LOWER(u.name) = LOWER($2) ORDER BY u.created_at LIMIT 1`,
      [fc.store_id, body.name]
    );
    let promoter = ur[0];
    if (promoter && promoter.status !== 'ACTIVE') throw new HttpError(403, 'Seu acesso foi bloqueado pela loja.');
    if (!promoter) {
      const id = newId('usr');
      await db.query(
        `INSERT INTO users (id, name, email, role, field_only) VALUES ($1, $2, $3, 'PROMOTER', true)`,
        [id, body.name, `campo-${id}@divulgador.invalid`]
      );
      await db.query('INSERT INTO user_store_access (user_id, store_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, fc.store_id]);
      promoter = { id, name: body.name };
    }

    // Aparelho
    let device: any;
    if (body.platform === 'ANDROID_APP') {
      const { rows } = await db.query(`SELECT * FROM tracker_devices WHERE kind = 'ANDROID_APP' AND install_hash = $1`, [sha256(body.installId!)]);
      device = rows[0];
      if (device && device.status !== 'ACTIVE') throw new HttpError(403, 'Este celular está bloqueado para rastreamento. Fale com a loja.');
      if (device) {
        await db.query('UPDATE tracker_devices SET user_id = $2, name = $3, app_version = $4, last_seen_at = NOW(), last_ip = $5 WHERE id = $1',
          [device.id, promoter.id, body.deviceName || device.name, body.appVersion ?? device.app_version, clientIp(req)]);
      } else {
        device = { id: newId('apr'), name: body.deviceName || `Celular de ${body.name.split(' ')[0]}` };
        await db.query(
          `INSERT INTO tracker_devices (id, user_id, kind, name, install_hash, app_version, last_seen_at, last_ip) VALUES ($1,$2,'ANDROID_APP',$3,$4,$5,NOW(),$6)`,
          [device.id, promoter.id, device.name, sha256(body.installId!), body.appVersion ?? null, clientIp(req)]
        );
      }
    } else {
      if (traccarIdentifier) {
        const { rows } = await db.query(`SELECT * FROM tracker_devices WHERE kind = 'TRACCAR_CLIENT' AND install_hash = $1`, [sha256(traccarIdentifier)]);
        device = rows[0];
        if (device && device.status !== 'ACTIVE') throw new HttpError(403, 'Este celular está bloqueado para rastreamento. Fale com a loja.');
      }
      if (device) {
        await db.query('UPDATE tracker_devices SET user_id = $2 WHERE id = $1', [device.id, promoter.id]);
      } else {
        // Primeira vez neste iPhone: identificador novo, configurado no Traccar Client pelo botão da página
        newIdentifier = newTrackerIdentifier();
        device = { id: newId('apr'), name: `iPhone de ${body.name.split(' ')[0]} (Traccar Client)` };
        await db.query(
          `INSERT INTO tracker_devices (id, user_id, kind, name, install_hash, identifier_hint) VALUES ($1,$2,'TRACCAR_CLIENT',$3,$4,$5)`,
          [device.id, promoter.id, device.name, sha256(newIdentifier), identifierHint(newIdentifier)]
        );
      }
    }

    // Um percurso por vez: acessos e percursos anteriores desta pessoa ou deste aparelho terminam agora
    const { rows: old } = await db.query(
      `SELECT id FROM field_passes WHERE ended_at IS NULL AND (user_id = $1 OR tracker_device_id = $2)`, [promoter.id, device.id]);
    const { rows: openSessions } = await db.query(
      `SELECT id FROM tracking_sessions WHERE status = 'IN_PROGRESS' AND (user_id = $1 OR tracker_device_id = $2)`, [promoter.id, device.id]);

    await db.query('INSERT INTO campaign_assignments (campaign_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [fc.campaign_id, promoter.id]);
    const sessionId = newId('ses');
    const passId = newId('pas');
    return { promoter, device, sessionId, passId, old: old.map((r) => r.id), openSessions: openSessions.map((r) => r.id) };
  });

  for (const id of result.old) await endPass(id, 'Um novo código foi usado neste celular');
  if (result.openSessions.length) {
    await pool.query(
      `UPDATE tracking_sessions SET status = 'FINISHED', finished_at = GREATEST(started_at, NOW()), finish_reason = 'Um novo código foi usado neste celular'
        WHERE id = ANY($1::text[]) AND status = 'IN_PROGRESS'`, [result.openSessions]);
  }

  const startedAt = new Date();
  const scope = `${fc.store_name} (${fc.store_code})`;
  await tx(async (db) => {
    await db.query(
      `INSERT INTO tracking_sessions (id, client_session_id, campaign_id, store_id, user_id, tracker_device_id, status, started_at, promoter_kind)
       VALUES ($1,$2,$3,$4,$5,$6,'IN_PROGRESS',$7,$8)`,
      [result.sessionId, `campo-${result.passId}`, fc.campaign_id, fc.store_id, result.promoter.id, result.device.id, startedAt, fc.promoter_kind ?? 'FOOT']
    );
    await db.query(
      `INSERT INTO field_passes (id, token_hash, code_id, store_id, campaign_id, user_id, tracker_device_id, session_id, platform, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [result.passId, sha256(token), fc.id, fc.store_id, fc.campaign_id, result.promoter.id, result.device.id, result.sessionId, body.platform, fc.expires_at]
    );
    await writeAuditRaw({ id: result.promoter.id, name: `${result.promoter.name} (divulgador)`, role: 'PROMOTER' },
      { action: 'TRACKING_STARTED', targetType: 'session', targetId: result.sessionId, targetName: fc.campaign_name, scope,
        details: `Pelo código da loja. Aparelho: ${result.device.name}.` },
      { ip: clientIp(req), device: deviceLabel(req) }, db);
  });

  const { rows: sr } = await pool.query(`${SESSION_SQL} WHERE t.id = $1`, [result.sessionId]);
  broadcast('tracking', { type: 'session', session: sessionDto(sr[0], await getInt('TRACKING_STALE_MINUTES')) }, fc.store_id, (u) => can(u.role, 'tracking.view'));
  emitWebhook('tracking.session.started', { sessionId: result.sessionId, campaignId: fc.campaign_id, storeId: fc.store_id, startedAt });

  // Cookie vale até 24 h depois do vencimento: o app ainda consegue mandar o que ficou guardado sem internet
  // (só entram pontos capturados durante o percurso)
  res.cookie(FIELD_COOKIE, token, cookieOpts(new Date(fc.expires_at).getTime() - Date.now() + 24 * 3600_000));
  const { rows: pr } = await pool.query(`${PASS_SQL} WHERE p.id = $1`, [result.passId]);
  return res.status(201).json({
    token,
    pass: passDto(pr[0]),
    traccar: body.platform === 'TRACCAR_CLIENT' ? { identifier: newIdentifier, configure: newIdentifier !== null } : null,
  });
}));

fieldRouter.get('/me', h(async (req, res) => {
  const p = await settle(await loadPass(req));
  return res.json(passDto(p));
}));

/**
 * Mapa de navegação do divulgador (tela do app/página com o percurso em andamento): área da campanha,
 * ruas anunciadas, loja e o caminho já feito. O celular avisa quando sai da área.
 */
fieldRouter.get('/nav', h(async (req, res) => {
  const p = await settle(await loadPass(req));
  if (!isOpen(p) || !p.session_id) return res.json({ active: false });
  const { rows: cr } = await pool.query(
    `SELECT c.name, a.name AS area_name, a.geometry AS area_geometry, s.name AS store_name, s.lat, s.lng
       FROM campaigns c JOIN stores s ON s.id = c.store_id LEFT JOIN coverage_areas a ON a.id = c.coverage_area_id WHERE c.id = $1`, [p.campaign_id]);
  const { rows: streets } = await pool.query('SELECT name, geometry FROM planned_streets WHERE campaign_id = $1', [p.campaign_id]);
  const track = await sessionTrack(p.session_id, await displayTrackParams());
  const c = cr[0] ?? {};
  return res.json({
    active: true,
    promoterKind: p.promoter_kind ?? 'FOOT',
    area: c.area_geometry ? { name: c.area_name, geometry: c.area_geometry } : null,
    store: c.lat === null || c.lat === undefined ? null : { name: c.store_name, lat: c.lat, lng: c.lng },
    streets: streets.map((x) => ({ name: x.name, geometry: x.geometry })),
    track: track.segments,
    /** distância da borda (m) para avisar que saiu da área: o GPS erra alguns metros */
    outsideMarginM: 30,
  });
}));

const FieldPoint = z.object({
  id: z.string().min(1).max(100),
  lat: z.number(), lng: z.number(),
  accuracy: z.number().nullable().optional(), altitude: z.number().nullable().optional(),
  speed: z.number().nullable().optional(), heading: z.number().nullable().optional(),
  capturedAt: z.string().datetime({ offset: true }),
});

/** Pontos do app Android. Depois do fim do acesso, só entram os capturados antes do fim; o resto é descartado. */
fieldRouter.post('/points', h(async (req, res) => {
  const { points, pendingPoints } = parse(z.object({
    points: z.array(FieldPoint).max(500, 'Envie no máximo 500 pontos por vez.'),
    pendingPoints: z.number().int().min(0).max(1_000_000).optional(),
  }), req.body);
  const p = await settle(await loadPass(req));
  const active = isOpen(p);
  if (!p.session_id) return res.json({ received: points.length, inserted: 0, dropped: points.length, stop: true });
  const endMs = p.ended_at ? Math.min(new Date(p.ended_at).getTime(), new Date(p.expires_at).getTime()) : new Date(p.expires_at).getTime();
  const startMs = new Date(p.started_at ?? p.created_at).getTime() - 60_000; // primeira posição pode ser de segundos antes
  const kept = points.filter((x) => { const t = new Date(x.capturedAt).getTime(); return t >= startMs && t <= endMs; });
  const { rows: sr } = await pool.query('SELECT * FROM tracking_sessions WHERE id = $1', [p.session_id]);
  const r = kept.length || pendingPoints !== undefined
    ? await insertSessionPoints(sr[0], kept.map((x) => ({ ...x, capturedAt: new Date(x.capturedAt) })), pendingPoints)
    : { inserted: 0, rejected: 0, duplicates: 0 };
  if (p.tracker_device_id) await pool.query('UPDATE tracker_devices SET last_seen_at = NOW(), last_ip = $2 WHERE id = $1', [p.tracker_device_id, clientIp(req)]).catch(() => {});
  return res.json({ received: points.length, ...r, dropped: points.length - kept.length, stop: !active });
}));

/**
 * iPhone: mostra de novo a configuração do Traccar Client durante o percurso (a página recarregou,
 * outro navegador, dados do Safari apagados). Gera um identificador novo para o aparelho deste acesso.
 */
fieldRouter.post('/traccar-config', h(async (req, res) => {
  const p = await settle(await loadPass(req));
  if (!isOpen(p)) throw new HttpError(409, 'O percurso já terminou. Digite seu nome e um código novo.');
  if (p.platform !== 'TRACCAR_CLIENT' || !p.tracker_device_id) throw new HttpError(400, 'Este percurso não usa o Traccar Client.');
  const identifier = newTrackerIdentifier();
  await pool.query('UPDATE tracker_devices SET install_hash = $2, identifier_hint = $3 WHERE id = $1',
    [p.tracker_device_id, sha256(identifier), identifierHint(identifier)]);
  return res.json({ identifier });
}));

fieldRouter.post('/finish', h(async (req, res) => {
  const p = await settle(await loadPass(req));
  if (isOpen(p)) await endPass(p.id, 'Finalizado pelo divulgador');
  const { rows } = await pool.query(`${PASS_SQL} WHERE p.id = $1`, [p.id]);
  return res.json(passDto(rows[0]));
}));

// ---------------------------------------------------------------- gestão (gerente da loja e Matriz)
export const fieldCodesRouter = Router();
fieldCodesRouter.use(requireAuth(), requireCapability('campaigns.manage'));

function codeDto(r: any) {
  return {
    id: r.id, code: r.code, storeId: r.store_id, campaignId: r.campaign_id, campaignName: r.campaign_name,
    createdBy: r.created_by_name, createdAt: r.created_at, expiresAt: r.expires_at, revokedAt: r.revoked_at,
    active: !r.revoked_at && new Date(r.expires_at).getTime() > Date.now(), uses: Number(r.uses ?? 0),
    promoterKind: r.promoter_kind ?? 'FOOT', promoterKindLabel: PROMOTER_KIND_LABEL[r.promoter_kind ?? 'FOOT'],
  };
}

fieldCodesRouter.get('/', h(async (req, res) => {
  const user = userOf(req);
  const storeId = String(req.query.storeId ?? '');
  assertStoreAccess(user, storeId);
  const { rows: st } = await pool.query('SELECT id, name, code FROM stores WHERE id = $1', [storeId]);
  if (!st[0]) throw new HttpError(404, 'Loja não encontrada.');
  const { rows: codes } = await pool.query(
    `SELECT fc.*, c.name AS campaign_name, u.name AS created_by_name, (SELECT COUNT(*) FROM field_passes p WHERE p.code_id = fc.id) AS uses
       FROM field_codes fc JOIN campaigns c ON c.id = fc.campaign_id LEFT JOIN users u ON u.id = fc.created_by
      WHERE fc.store_id = $1 AND fc.revoked_at IS NULL AND fc.expires_at > NOW() ORDER BY fc.created_at DESC`, [storeId]);
  const { rows: passes } = await pool.query(
    `${PASS_SQL} WHERE p.store_id = $1 AND (p.ended_at IS NULL OR p.ended_at > NOW() - INTERVAL '12 hours') ORDER BY p.ended_at IS NULL DESC, p.created_at DESC LIMIT 100`, [storeId]);
  const { rows: camps } = await pool.query(`SELECT id, name FROM campaigns WHERE store_id = $1 AND status = 'ACTIVE' ORDER BY name`, [storeId]);
  return res.json({
    store: { id: st[0].id, name: st[0].name, code: st[0].code, linkPath: `/l/${encodeURIComponent(st[0].code)}` },
    codes: codes.map(codeDto),
    passes: passes.map(passDto),
    campaigns: camps,
    hours: CODE_HOURS,
  });
}));

/** Código de 6 números, único entre os códigos que ainda valem */
async function uniqueCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const { rows } = await pool.query(`SELECT 1 FROM field_codes WHERE code = $1 AND revoked_at IS NULL AND expires_at > NOW() - INTERVAL '1 day'`, [code]);
    if (!rows[0]) return code;
  }
  throw new HttpError(503, 'Não foi possível gerar um código agora. Tente de novo.');
}

fieldCodesRouter.post('/', h(async (req, res) => {
  const user = userOf(req);
  if (user.apiKey) throw new HttpError(403, 'Códigos de campo são gerados na plataforma.');
  const body = parse(z.object({
    campaignId: z.string(),
    hours: z.number().int().refine((n) => (CODE_HOURS as readonly number[]).includes(n), 'Escolha a validade.'),
    promoterKind: promoterKindSchema.default('FOOT'),
  }), req.body);
  const { rows } = await pool.query('SELECT * FROM campaigns WHERE id = $1', [body.campaignId]);
  const c = rows[0];
  if (!c || !hasStoreAccess(user, c.store_id)) throw new HttpError(404, 'Campanha não encontrada.');
  if (c.status !== 'ACTIVE') throw new HttpError(409, 'Ative a campanha antes de gerar o código.');
  const code = await uniqueCode();
  const id = newId('cod');
  await pool.query(
    `INSERT INTO field_codes (id, store_id, campaign_id, code, created_by, expires_at, promoter_kind) VALUES ($1,$2,$3,$4,$5, NOW() + make_interval(hours => $6), $7)`,
    [id, c.store_id, c.id, code, user.id, body.hours, body.promoterKind]
  );
  await audit(req, { action: 'FIELD_CODE_CREATED', targetType: 'campaign', targetId: c.id, targetName: c.name, scope: await storeLabel(c.store_id),
    details: `Código válido por ${body.hours} h. ${PROMOTER_KIND_LABEL[body.promoterKind]}.` });
  const { rows: r } = await pool.query(`SELECT fc.*, $2::text AS campaign_name, $3::text AS created_by_name, 0 AS uses FROM field_codes fc WHERE fc.id = $1`, [id, c.name, user.name]);
  return res.status(201).json(codeDto(r[0]));
}));

fieldCodesRouter.post('/:id/revoke', h(async (req, res) => {
  const user = userOf(req);
  const { rows } = await pool.query('SELECT * FROM field_codes WHERE id = $1', [req.params.id]);
  const fc = rows[0];
  if (!fc || !hasStoreAccess(user, fc.store_id)) throw new HttpError(404, 'Código não encontrado.');
  await pool.query('UPDATE field_codes SET revoked_at = COALESCE(revoked_at, NOW()) WHERE id = $1', [fc.id]);
  const { rows: open } = await pool.query('SELECT id FROM field_passes WHERE code_id = $1 AND ended_at IS NULL', [fc.id]);
  for (const p of open) await endPass(p.id, `Código cancelado por ${user.auditName}`);
  await audit(req, { action: 'FIELD_CODE_REVOKED', targetType: 'field_code', targetId: fc.id, scope: await storeLabel(fc.store_id),
    details: open.length ? `${open.length} percurso(s) finalizado(s).` : undefined });
  return res.json({ ok: true, finished: open.length });
}));

/** A loja finaliza o percurso de um divulgador (o celular volta para a tela de nome e código) */
fieldCodesRouter.post('/passes/:id/end', h(async (req, res) => {
  const user = userOf(req);
  const { rows } = await pool.query('SELECT * FROM field_passes WHERE id = $1', [req.params.id]);
  const p = rows[0];
  if (!p || !hasStoreAccess(user, p.store_id)) throw new HttpError(404, 'Percurso não encontrado.');
  await endPass(p.id, `Finalizado por ${user.auditName}`);
  return res.json({ ok: true });
}));

