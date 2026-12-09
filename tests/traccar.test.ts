import { beforeAll, describe, it, expect } from 'vitest';
import { app, completeSetup, createStore, createUser, login, pool, request, resetDb } from './helpers';
import { parseOsmAnd, parseTimestamp } from '../server/ingest/osmand';

const base = { lat: -22.9, lng: -43.18 };
const iso = (ms: number) => new Date(ms).toISOString();
/** Corpo JSON como o Traccar Client 9.x envia */
const jsonBody = (deviceId: string, ms: number, extra: Record<string, unknown> = {}) => ({
  device_id: deviceId,
  location: {
    timestamp: iso(ms), uuid: `u-${ms}`, is_moving: true, odometer: 10,
    coords: { latitude: base.lat + 0.0001, longitude: base.lng + 0.0001, accuracy: 6, speed: 1.2, heading: 90, altitude: 15 },
    battery: { level: 0.73, is_charging: false }, activity: { type: 'walking' }, ...extra,
  },
});
const pointsOf = async (sid: string) => (await pool.query('SELECT COUNT(*)::int AS n FROM gps_points WHERE session_id = $1', [sid])).rows[0].n;

describe('protocolo OsmAnd (conversão)', () => {
  it('lê o JSON das versões novas do app', () => {
    const r = parseOsmAnd({}, jsonBody('ABC12345', Date.UTC(2026, 11, 9, 13, 0, 0)));
    expect(r.deviceId).toBe('ABC12345');
    expect(r.positions).toHaveLength(1);
    const p = r.positions[0];
    expect(p).toMatchObject({ id: `u-${Date.UTC(2026, 11, 9, 13, 0, 0)}`, accuracy: 6, speed: 1.2, heading: 90, battery: 73, charging: false, valid: true });
    expect(p.capturedAt.toISOString()).toBe('2026-12-09T13:00:00.000Z');
  });
  it('lê uma lista de posições guardadas e ignora valores -1', () => {
    const r = parseOsmAnd({}, { device_id: 'X', location: [
      { timestamp: '2026-12-09T13:00:00Z', coords: { latitude: 1, longitude: 2, speed: -1, heading: -1, accuracy: 5 }, battery: { level: -1 } },
      { timestamp: '2026-12-09T13:00:05Z', coords: { latitude: 1.1, longitude: 2.1 } },
    ] });
    expect(r.positions).toHaveLength(2);
    expect(r.positions[0]).toMatchObject({ speed: null, heading: null, battery: null });
  });
  it('lê os parâmetros na URL das versões antigas (velocidade em nós)', () => {
    const r = parseOsmAnd({ id: '123456', lat: '-22.9', lon: '-43.18', timestamp: '1765285200', speed: '10', bearing: '45', batt: '88', accuracy: '7.5' }, {});
    expect(r.deviceId).toBe('123456');
    expect(r.positions[0].speed).toBeCloseTo(5.14444, 4);
    expect(r.positions[0]).toMatchObject({ heading: 45, battery: 88, accuracy: 7.5 });
    expect(r.positions[0].capturedAt.getTime()).toBe(1765285200 * 1000);
  });
  it('aceita horário em segundos, milissegundos, ISO e "aaaa-mm-dd hh:mm:ss"', () => {
    expect(parseTimestamp('1765285200')!.getTime()).toBe(1765285200000);
    expect(parseTimestamp('1765285200000')!.getTime()).toBe(1765285200000);
    expect(parseTimestamp('2025-12-09 13:00:00')!.toISOString()).toBe('2025-12-09T13:00:00.000Z');
    expect(parseTimestamp('lixo')).toBeNull();
  });
});

describe('Traccar Client no RASTRO', () => {
  let loja: string, gerente: any, div: any, divId: string, outro: any, camp: string, ident: string, trackerId: string, sid: string;
  const gps = () => request(app);

  beforeAll(async () => {
    await resetDb();
    await completeSetup();
    loja = await createStore('T', base);
    gerente = await login((await createUser('STORE_MANAGER', { stores: [loja] })).email);
    const d = await createUser('STORE_MANAGER', { stores: [loja] });
    divId = d.id;
    div = await login(d.email);
    outro = await login((await createUser('STORE_MANAGER', { stores: [loja] })).email);
    const area = await gerente.post('/api/territory/areas').send({ storeId: loja, name: 'Raio', kind: 'RADIUS', radiusM: 800 });
    const c = await gerente.post('/api/campaigns').send({ storeId: loja, name: 'Panfletagem', areaId: area.body.id, assigneeIds: [divId] });
    camp = c.body.id;
    await gerente.post(`/api/campaigns/${camp}/status`).send({ status: 'ACTIVE' });
  });

  it('o divulgador gera o identificador do app (guardado só como hash)', async () => {
    const r = await div.post('/api/tracking/traccar/setup').send({});
    expect(r.status).toBe(200);
    ident = r.body.identifier;
    trackerId = r.body.id;
    expect(ident).toMatch(/^[A-Z2-9]{12}$/);
    expect(r.body.identifierHint).toBe(ident.slice(-4));
    const { rows } = await pool.query('SELECT install_hash, kind FROM tracker_devices WHERE id = $1', [trackerId]);
    expect(rows[0].kind).toBe('TRACCAR_CLIENT');
    expect(rows[0].install_hash).not.toContain(ident);
    const mine = await div.get('/api/tracking/my-campaigns');
    expect(mine.body.traccar.id).toBe(trackerId);
  });

  it('aparelho desconhecido recebe 404 e nada é gravado', async () => {
    const r = await gps().post('/api/gps/osmand').send(jsonBody('NAOEXISTE99', Date.now()));
    expect(r.status).toBe(404);
  });

  it('fora de percurso a posição é descartada (200, sem gravar), mas a bateria é atualizada', async () => {
    const r = await gps().post('/api/gps/osmand').send(jsonBody(ident, Date.now() - 1000));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ accepted: 0, ignored: 1 });
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM gps_points');
    expect(rows[0].n).toBe(0);
    const t = await pool.query('SELECT battery_pct, last_seen_at FROM tracker_devices WHERE id = $1', [trackerId]);
    expect(t.rows[0].battery_pct).toBe(73);
    expect(t.rows[0].last_seen_at).not.toBeNull();
  });

  it('outra pessoa não usa o aparelho do divulgador', async () => {
    const r = await outro.post('/api/tracking/sessions').send({ clientSessionId: 'traccar-outro-01', campaignId: camp, trackerDeviceId: trackerId });
    expect(r.status).toBe(403);
  });

  it('"Iniciar percurso" pela plataforma passa a gravar as posições do app', async () => {
    const start = Date.now() - 60_000;
    const s = await div.post('/api/tracking/sessions').send({ clientSessionId: 'traccar-sessao-01', campaignId: camp, trackerDeviceId: trackerId, startedAt: iso(start) });
    expect(s.status).toBe(201);
    expect(s.body.device.kind).toBe('TRACCAR_CLIENT');
    sid = s.body.id;
    // posição de antes do início (estava guardada no app): descartada
    const before = await gps().post('/api/gps/osmand').send(jsonBody(ident, start - 30_000));
    expect(before.body).toMatchObject({ accepted: 0, ignored: 1 });
    const a = await gps().post('/api/gps/osmand').send(jsonBody(ident, start + 10_000));
    expect(a.body).toMatchObject({ accepted: 1, ignored: 0 });
    const again = await gps().post('/api/gps/osmand').send(jsonBody(ident, start + 10_000));
    expect(again.body).toMatchObject({ accepted: 0, duplicates: 1 });
    // formato antigo, parâmetros na URL
    const old = await gps().get('/api/gps/osmand').query({ id: ident, lat: base.lat + 0.0002, lon: base.lng + 0.0002, timestamp: Math.floor((start + 20_000) / 1000), speed: 2 });
    expect(old.status).toBe(200);
    expect(old.body.accepted).toBe(1);
    expect(await pointsOf(sid)).toBe(2);
  });

  it('aparece ao vivo no mapa da loja', async () => {
    const r = await gerente.get('/api/tracking/live');
    const s = r.body.find((x: any) => x.id === sid);
    expect(s.lastPosition).not.toBeNull();
    expect(s.device.kind).toBe('TRACCAR_CLIENT');
  });

  it('"Finalizar percurso": posições depois do fim são descartadas; atrasadas de dentro do percurso entram', async () => {
    const finishAt = Date.now() - 5_000;
    const f = await div.post(`/api/tracking/sessions/${sid}/finish`).send({ reason: 'USER', finishedAt: iso(finishAt) });
    expect(f.body.status).toBe('FINISHED');
    const after = await gps().post('/api/gps/osmand').send(jsonBody(ident, Date.now()));
    expect(after.body).toMatchObject({ accepted: 0, ignored: 1 });
    const late = await gps().post('/api/gps/osmand').send(jsonBody(ident, finishAt - 15_000));
    expect(late.body.accepted).toBe(1);
    expect(await pointsOf(sid)).toBe(3);
  });

  it('a gestão inicia o percurso pelo divulgador; gerente de outra loja não', async () => {
    const outraLoja = await createStore('T2', base);
    const gerenteOutra = await login((await createUser('STORE_MANAGER', { stores: [outraLoja] })).email);
    const no = await gerenteOutra.post('/api/tracking/sessions/start-for').send({ campaignId: camp, trackerDeviceId: trackerId });
    expect(no.status).toBe(404);
    const r = await gerente.post('/api/tracking/sessions/start-for').send({ campaignId: camp, trackerDeviceId: trackerId });
    expect(r.status).toBe(201);
    expect(r.body.userId).toBe(divId);
    const dup = await gerente.post('/api/tracking/sessions/start-for').send({ campaignId: camp, trackerDeviceId: trackerId });
    expect(dup.status).toBe(409);
    const p = await gps().post('/api/gps/osmand').send(jsonBody(ident, Date.now()));
    expect(p.body.accepted).toBe(1);
    const fin = await gerente.post(`/api/tracking/sessions/${r.body.id}/finish`).send({});
    expect(fin.body.status).toBe('FINISHED');
  });

  it('novo identificador: o anterior para de valer', async () => {
    const r = await div.post(`/api/trackers/${trackerId}/identifier`).send({});
    expect(r.status).toBe(200);
    expect(r.body.identifier).not.toBe(ident);
    expect((await gps().post('/api/gps/osmand').send(jsonBody(ident, Date.now()))).status).toBe(404);
    ident = r.body.identifier;
    expect((await gps().post('/api/gps/osmand').send(jsonBody(ident, Date.now()))).status).toBe(200);
  });

  it('aparelho bloqueado recebe 403', async () => {
    await pool.query(`UPDATE tracker_devices SET status = 'BLOCKED' WHERE id = $1`, [trackerId]);
    const r = await gps().post('/api/gps/osmand').send(jsonBody(ident, Date.now()));
    expect(r.status).toBe(403);
  });
});

describe('cadastro pela administração', () => {
  it('cadastra Traccar Client com identificador gerado e lista para a gestão da campanha', async () => {
    const loja = await createStore('A');
    const admin = await login((await createUser('ADMIN')).email);
    const p = await createUser('PROMOTER', { stores: [loja] });
    const r = await admin.post('/api/trackers').send({ kind: 'TRACCAR_CLIENT', name: 'Celular da Ana', userId: p.id });
    expect(r.status).toBe(201);
    expect(r.body.identifier).toMatch(/^[A-Z2-9]{12}$/);
    const curto = await admin.post('/api/trackers').send({ kind: 'TRACCAR_CLIENT', name: 'Curto', userId: p.id, identifier: '123' });
    expect(curto.status).toBe(400);
    const list = await admin.get('/api/trackers');
    expect(list.body.find((t: any) => t.id === r.body.id).kindLabel).toBe('Traccar Client (celular)');
    const area = await admin.post('/api/territory/areas').send({ storeId: loja, name: 'Raio', kind: 'RADIUS', radiusM: 500 });
    const c = await admin.post('/api/campaigns').send({ storeId: loja, name: 'Campanha Ana', areaId: area.body.id, assigneeIds: [p.id] });
    expect(c.status).toBe(201);
    const ext = await admin.get(`/api/tracking/external-trackers?campaignId=${c.body.id}`);
    expect(ext.status).toBe(200);
    expect(ext.body.map((x: any) => x.id)).toContain(r.body.id);
  });
});
