import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import http from 'http';
import { app, completeSetup, createStore, createUser, login, pool, request, resetDb } from './helpers';

// Overpass simulado: a avenida por onde o carro de som passa
const base = { lat: -22.9, lng: -43.18 };
let server: http.Server;
let queries = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => {
      queries++;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ elements: [
        { type: 'way', id: 77, tags: { highway: 'primary', name: 'Avenida São Bernardo' }, geometry: [{ lat: base.lat, lon: base.lng - 0.01 }, { lat: base.lat, lon: base.lng + 0.02 }] },
      ] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  process.env.OVERPASS_URL = `http://127.0.0.1:${(server.address() as any).port}/api/interpreter`;
  await resetDb();
  await completeSetup();
});
afterAll(() => server.close());

describe('carro de som: tipo, velocidade e ruas', () => {
  it('o código define o tipo, e o relatório mostra a velocidade e a rua', async () => {
    const loja = await createStore('som-teste', base);
    const g = await login((await createUser('STORE_MANAGER', { stores: [loja] })).email);
    const area = await g.post('/api/territory/areas').send({ storeId: loja, name: 'Raio', kind: 'RADIUS', radiusM: 3000 });
    const c = await g.post('/api/campaigns').send({ storeId: loja, name: 'Carro de som domingo', areaId: area.body.id });
    await g.post(`/api/campaigns/${c.body.id}/status`).send({ status: 'ACTIVE' });
    const code = await g.post('/api/field-codes').send({ campaignId: c.body.id, hours: 8, promoterKind: 'SOUND_CAR' });
    expect(code.status).toBe(201);
    expect(code.body.promoterKind).toBe('SOUND_CAR');

    const a = request.agent(app);
    const r = await a.post('/api/field/redeem').send({ code: code.body.code, name: 'Carlos', platform: 'ANDROID_APP', installId: 'instalacao-android-som-01' });
    expect(r.status).toBe(201);
    const sid = r.body.pass.sessionId;

    // ~40 km/h pela avenida (11 m por segundo), um ponto por segundo
    const t0 = Date.now() - 50_000;
    const step = 11 / (111_195 * Math.cos((22.9 * Math.PI) / 180));
    const points = Array.from({ length: 45 }, (_, i) => ({ id: `s${i}`, lat: base.lat, lng: base.lng + i * step, accuracy: 6, capturedAt: new Date(t0 + i * 1000).toISOString() }));
    expect((await a.post('/api/field/points').send({ points })).body.inserted).toBe(45);
    const nav = await a.get('/api/field/nav');
    expect(nav.body).toMatchObject({ active: true, promoterKind: 'SOUND_CAR', outsideMarginM: 30 });
    expect(nav.body.area.geometry.type).toBe('Polygon');
    expect(nav.body.track.length).toBe(1);
    await a.post('/api/field/finish').send({});
    expect((await a.get('/api/field/nav')).body.active).toBe(false);

    const s = await g.get(`/api/tracking/sessions/${sid}`);
    expect(s.body.promoterKind).toBe('SOUND_CAR');
    const rep = await g.get(`/api/tracking/sessions/${sid}/report`);
    expect(rep.status).toBe(200);
    expect(rep.body.status).toBe('OK');
    expect(rep.body.streets.map((x: any) => x.name)).toEqual(['Avenida São Bernardo']);
    expect(rep.body.speedRuns[0].band).toBe('30_50');
    expect(rep.body.pieces[0]).toMatchObject({ street: 'Avenida São Bernardo', highwayLabel: 'Avenida principal', band: '30_50' });
    expect(rep.body.avgSpeedKmh).toBeGreaterThan(35);
    expect(rep.body.avgSpeedKmh).toBeLessThan(45);

    // gravado no banco, para consulta
    const { rows } = await pool.query('SELECT street_name, avg_speed_kmh FROM session_street_visits WHERE session_id = $1', [sid]);
    expect(rows[0].street_name).toBe('Avenida São Bernardo');
    // não consulta o mapa de novo se nada mudou
    const before = queries;
    await g.get(`/api/tracking/sessions/${sid}/report`);
    expect(queries).toBe(before);

    const csv = await g.get(`/api/tracking/sessions/${sid}/report.csv`);
    expect(csv.text).toContain('Avenida São Bernardo');

    const k = await g.patch(`/api/tracking/sessions/${sid}/kind`).send({ promoterKind: 'FOOT' });
    expect(k.body.promoterKind).toBe('FOOT');
  });
});
