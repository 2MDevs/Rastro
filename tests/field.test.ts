import { beforeAll, describe, it, expect } from 'vitest';
import { app, completeSetup, createStore, createUser, login, pool, request, resetDb } from './helpers';
import { endPass } from '../server/routes/field';

const base = { lat: -22.9, lng: -43.18 };
const iso = (ms: number) => new Date(ms).toISOString();
const pt = (id: string, ms: number) => ({ id, lat: base.lat + 0.0001, lng: base.lng + 0.0001, accuracy: 6, capturedAt: iso(ms) });

let loja: string, outraLoja: string, gerente: any, gerenteOutra: any, camp: string, storeCode: string;

beforeAll(async () => {
  await resetDb();
  await completeSetup();
  loja = await createStore('campo-teste', base);
  outraLoja = await createStore('campo-outra', base);
  storeCode = 'campo-teste';
  gerente = await login((await createUser('STORE_MANAGER', { stores: [loja] })).email);
  gerenteOutra = await login((await createUser('STORE_MANAGER', { stores: [outraLoja] })).email);
  const area = await gerente.post('/api/territory/areas').send({ storeId: loja, name: 'Raio', kind: 'RADIUS', radiusM: 800 });
  const c = await gerente.post('/api/campaigns').send({ storeId: loja, name: 'Panfletagem sábado', areaId: area.body.id });
  camp = c.body.id;
});

async function newCode(hours = 8) {
  const r = await gerente.post('/api/field-codes').send({ campaignId: camp, hours });
  expect(r.status).toBe(201);
  return r.body;
}

describe('código da loja', () => {
  it('só gera código para campanha ativa e da própria loja', async () => {
    expect((await gerente.post('/api/field-codes').send({ campaignId: camp, hours: 8 })).status).toBe(409);
    await gerente.post(`/api/campaigns/${camp}/status`).send({ status: 'ACTIVE' });
    expect((await gerenteOutra.post('/api/field-codes').send({ campaignId: camp, hours: 8 })).status).toBe(404);
    const c = await newCode();
    expect(c.code).toMatch(/^\d{6}$/);
    const list = await gerente.get(`/api/field-codes?storeId=${loja}`);
    expect(list.body.codes.map((x: any) => x.code)).toContain(c.code);
    expect(list.body.store.linkPath).toBe('/l/campo-teste');
    expect((await gerenteOutra.get(`/api/field-codes?storeId=${loja}`)).status).toBe(404);
  });

  it('a página do link mostra só o nome da loja', async () => {
    const r = await request(app).get(`/api/field/store/${storeCode}`);
    expect(r.body).toEqual({ name: 'Loja campo-teste', code: 'campo-teste' });
    expect((await request(app).get('/api/field/store/nao-existe')).status).toBe(404);
  });

  it('código errado é recusado', async () => {
    const r = await request(app).post('/api/field/redeem').send({ code: '000000', name: 'Ana', platform: 'ANDROID_APP', installId: 'instalacao-android-000001' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('BAD_CODE');
  });
});

describe('Android: nome + código', () => {
  let agent: any, code: any, sessionId: string;
  it('inicia o percurso na campanha do código, sem conta', async () => {
    code = await newCode();
    agent = request.agent(app);
    const r = await agent.post('/api/field/redeem').send({ code: code.code, name: '  Ana   Souza ', platform: 'ANDROID_APP', installId: 'instalacao-android-000001', deviceName: 'Moto G' });
    expect(r.status).toBe(201);
    expect(r.body.pass).toMatchObject({ active: true, promoterName: 'Ana Souza', platform: 'ANDROID_APP', campaign: { id: camp } });
    sessionId = r.body.pass.sessionId;

    const { rows } = await pool.query('SELECT u.role, u.field_only, u.password_hash, t.status FROM tracking_sessions t JOIN users u ON u.id = t.user_id WHERE t.id = $1', [sessionId]);
    expect(rows[0]).toMatchObject({ role: 'PROMOTER', field_only: true, password_hash: null, status: 'IN_PROGRESS' });
    const me = await agent.get('/api/field/me');
    expect(me.body.active).toBe(true);
  });

  it('recebe pontos do app e aparece ao vivo para a loja', async () => {
    const now = Date.now();
    const r = await agent.post('/api/field/points').send({ points: [pt('a1', now - 2000), pt('a2', now - 1000)] });
    expect(r.body).toMatchObject({ inserted: 2, stop: false });
    const live = await gerente.get('/api/tracking/live');
    expect(live.body.map((s: any) => s.id)).toContain(sessionId);
    const list = await gerente.get(`/api/field-codes?storeId=${loja}`);
    expect(list.body.passes[0]).toMatchObject({ promoterName: 'Ana Souza', active: true, pointsCount: 2 });
  });

  it('mesmo nome na mesma loja é a mesma pessoa', async () => {
    const other = request.agent(app);
    const r = await other.post('/api/field/redeem').send({ code: code.code, name: 'ana souza', platform: 'ANDROID_APP', installId: 'instalacao-android-000002' });
    expect(r.status).toBe(201);
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM users WHERE field_only`);
    expect(rows[0].n).toBe(1);
    // a pessoa só tem um percurso por vez: o do primeiro celular terminou
    const me = await agent.get('/api/field/me');
    expect(me.body.active).toBe(false);
    const p = await other.post('/api/field/finish').send({});
    expect(p.body.active).toBe(false);
  });

  it('quando o código vence: percurso fecha, app recebe "parar" e pontos depois do fim são descartados', async () => {
    const c = await newCode(1);
    const a = request.agent(app);
    const r = await a.post('/api/field/redeem').send({ code: c.code, name: 'Bruno', platform: 'ANDROID_APP', installId: 'instalacao-android-000003' });
    const sid = r.body.pass.sessionId;
    const t0 = Date.now();
    await a.post('/api/field/points').send({ points: [pt('b1', t0)] });
    // simula o vencimento: código e acesso venceram 1 s atrás
    await pool.query(`UPDATE field_passes SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [r.body.pass.id]);
    const late = await a.post('/api/field/points').send({ points: [pt('b2', t0 + 500), pt('b3', Date.now() + 1000)] });
    expect(late.body.stop).toBe(true);
    const me = await a.get('/api/field/me');
    expect(me.body).toMatchObject({ active: false, endReason: 'O código da loja venceu' });
    const { rows } = await pool.query('SELECT status, finish_reason FROM tracking_sessions WHERE id = $1', [sid]);
    expect(rows[0].status).toBe('FINISHED');
    const { rows: pts } = await pool.query('SELECT client_point_id FROM gps_points WHERE session_id = $1 ORDER BY client_point_id', [sid]);
    expect(pts.map((x) => x.client_point_id)).not.toContain('b3');
  });

  it('a loja cancela o código e o percurso termina', async () => {
    const c = await newCode();
    const a = request.agent(app);
    await a.post('/api/field/redeem').send({ code: c.code, name: 'Carla', platform: 'ANDROID_APP', installId: 'instalacao-android-000004' });
    const rev = await gerente.post(`/api/field-codes/${c.id}/revoke`).send({});
    expect(rev.body.finished).toBe(1);
    expect((await a.get('/api/field/me')).body.active).toBe(false);
    const again = await request(app).post('/api/field/redeem').send({ code: c.code, name: 'Carla', platform: 'ANDROID_APP', installId: 'instalacao-android-000004' });
    expect(again.status).toBe(400);
  });

  it('sem acesso: pontos são recusados', async () => {
    expect((await request(app).post('/api/field/points').send({ points: [] })).status).toBe(401);
  });
  void endPass;
});

describe('iPhone: Traccar Client pelo link da loja', () => {
  it('primeira vez gera o identificador para configurar o app; depois reaproveita', async () => {
    const c = await newCode();
    const a = request.agent(app);
    const r = await a.post('/api/field/redeem').send({ code: c.code, name: 'Davi', platform: 'TRACCAR_CLIENT' });
    expect(r.status).toBe(201);
    expect(r.body.traccar.configure).toBe(true);
    const ident = r.body.traccar.identifier;
    expect(ident).toMatch(/^[A-Z2-9]{12}$/);
    const sid = r.body.pass.sessionId;
    // posição do Traccar Client entra no percurso aberto pelo código
    const pos = await request(app).post('/api/gps/osmand').send({ device_id: ident, location: { timestamp: iso(Date.now()), uuid: 'tc1', coords: { latitude: base.lat, longitude: base.lng + 0.0002, accuracy: 5 } } });
    expect(pos.body.accepted).toBe(1);
    const { rows } = await pool.query('SELECT accepted_points FROM tracking_sessions WHERE id = $1', [sid]);
    expect(rows[0].accepted_points).toBe(1);
    // finaliza pela página: posições depois disso são descartadas
    await a.post('/api/field/finish').send({});
    const after = await request(app).post('/api/gps/osmand').send({ device_id: ident, location: { timestamp: iso(Date.now() + 2000), uuid: 'tc2', coords: { latitude: base.lat, longitude: base.lng } } });
    expect(after.body).toMatchObject({ accepted: 0, ignored: 1 });
    // outro dia, mesmo iPhone: não precisa configurar de novo
    const c2 = await newCode();
    const r2 = await request(app).post('/api/field/redeem').send({ code: c2.code, name: 'Davi', platform: 'TRACCAR_CLIENT', traccarId: ident });
    expect(r2.body.traccar).toEqual({ identifier: null, configure: false });
  });
});

describe('iPhone: configuração do Traccar Client de novo', () => {
  it('durante o percurso gera outro identificador e o anterior para de valer', async () => {
    const c = await newCode();
    const a = request.agent(app);
    const r = await a.post('/api/field/redeem').send({ code: c.code, name: 'Elisa', platform: 'TRACCAR_CLIENT' });
    const old = r.body.traccar.identifier;
    const cfg = await a.post('/api/field/traccar-config').send({});
    expect(cfg.status).toBe(200);
    expect(cfg.body.identifier).not.toBe(old);
    const pos = (id: string) => request(app).post('/api/gps/osmand').send({ device_id: id, location: { timestamp: iso(Date.now()), uuid: `e-${id}`, coords: { latitude: base.lat, longitude: base.lng } } });
    expect((await pos(old)).status).toBe(404);
    expect((await pos(cfg.body.identifier)).body.accepted).toBe(1);
    await a.post('/api/field/finish').send({});
    expect((await a.post('/api/field/traccar-config').send({})).status).toBe(409);
  });
});
