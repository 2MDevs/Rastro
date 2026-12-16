import { beforeAll, describe, it, expect } from 'vitest';
import { app, completeSetup, createStore, createUser, login, pool, request, resetDb, PASSWORD } from './helpers';

let lojaA: string, lojaB: string;
let admin: any, gerenteA: any, gerenteB: any, coord: any, divulgadorEmail: string;
let campB: string;

beforeAll(async () => {
  await resetDb();
  await completeSetup();
  lojaA = await createStore('A');
  lojaB = await createStore('B');
  admin = await login((await createUser('ADMIN')).email);
  coord = await login((await createUser('COORDINATOR')).email);
  gerenteA = await login((await createUser('STORE_MANAGER', { stores: [lojaA] })).email);
  gerenteB = await login((await createUser('STORE_MANAGER', { stores: [lojaB] })).email);
  divulgadorEmail = (await createUser('PROMOTER', { stores: [lojaA] })).email;
  const c = await gerenteB.post('/api/campaigns').send({ storeId: lojaB, name: 'Campanha da B' });
  campB = c.body.id;
});

describe('isolamento entre lojas', () => {
  it('gerente só lista a própria loja', async () => {
    const r = await gerenteA.get('/api/stores');
    expect(r.body.map((s: any) => s.id)).toEqual([lojaA]);
  });
  it('gerente não abre loja, campanha nem território de outra loja (404)', async () => {
    expect((await gerenteA.get(`/api/stores/${lojaB}`)).status).toBe(404);
    expect((await gerenteA.get(`/api/campaigns/${campB}`)).status).toBe(404);
    expect((await gerenteA.get(`/api/territory/areas?storeId=${lojaB}`)).status).toBe(404);
    expect((await gerenteA.get(`/api/reports/dashboard?storeId=${lojaB}`)).status).toBe(404);
  });
  it('gerente não cria nada em outra loja, mesmo mandando o storeId', async () => {
    expect((await gerenteA.post('/api/campaigns').send({ storeId: lojaB, name: 'Invasão' })).status).toBe(404);
    expect((await gerenteA.post('/api/territory/areas').send({ storeId: lojaB, name: 'X', kind: 'RADIUS', radiusM: 500 })).status).toBe(404);
  });
  it('listas da loja não trazem dados de outra loja', async () => {
    const r = await gerenteA.get('/api/campaigns');
    expect(r.body.some((c: any) => c.storeId === lojaB)).toBe(false);
    const d = await gerenteA.get('/api/reports/dashboard');
    expect(d.body.stores.map((s: any) => s.id)).toEqual([lojaA]);
  });
  it('coordenador (Matriz) vê todas as lojas', async () => {
    const r = await coord.get('/api/stores');
    expect(r.body.map((s: any) => s.id).sort()).toEqual([lojaA, lojaB].sort());
  });
});

describe('permissões por perfil', () => {
  it('coordenador não gerencia usuários nem vê auditoria', async () => {
    expect((await coord.get('/api/users')).status).toBe(403);
    expect((await coord.get('/api/audit')).status).toBe(403);
  });
  it('gerente não cria loja; administrador cria', async () => {
    expect((await gerenteA.post('/api/stores').send({ code: 'C', name: 'Loja C' })).status).toBe(403);
    expect((await admin.post('/api/stores').send({ code: 'C', name: 'Loja C' })).status).toBe(201);
  });
  it('administrador não acessa a tela Integração nem a atualização', async () => {
    expect((await admin.get('/api/integration/settings')).status).toBe(403);
    expect((await admin.post('/api/system-update').send({ password: 'x' })).status).toBe(403);
  });
  it('divulgador não entra mais com e-mail e senha (só pelo código da loja)', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: divulgadorEmail, password: PASSWORD });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('PROMOTER_NO_LOGIN');
    expect((await request(app).post('/api/auth/check-email').send({ email: divulgadorEmail })).status).toBe(403);
  });
  it('ninguém atribui perfil acima do próprio', async () => {
    const r = await admin.post('/api/users').send({ name: 'Novo Dev', email: 'novo.dev@teste.local', role: 'DEVELOPER' });
    expect(r.status).toBe(403);
  });
  it('gerente precisa de loja e não se cria mais conta de divulgador', async () => {
    const r = await admin.post('/api/users').send({ name: 'Sem Loja', email: 'semloja@teste.local', role: 'STORE_MANAGER', storeIds: [] });
    expect(r.status).toBe(400);
    const d = await admin.post('/api/users').send({ name: 'Divulgador', email: 'div.x@teste.local', role: 'PROMOTER', storeIds: [lojaA] });
    expect(d.status).toBe(400);
  });
  it('criar usuário envia link para criar a senha (sem senha definida por terceiros)', async () => {
    const r = await admin.post('/api/users').send({ name: 'Gerente Novo', email: 'div.novo@teste.local', role: 'STORE_MANAGER', storeIds: [lojaA] });
    expect(r.status).toBe(201);
    expect(r.body.inviteSent).toBe(true);
    const { rows } = await pool.query(`SELECT password_hash FROM users WHERE email = 'div.novo@teste.local'`);
    expect(rows[0].password_hash).toBeNull();
  });
});

describe('chaves de API', () => {
  it('chave só consulta o que o escopo permite e nunca entra nas telas de sistema', async () => {
    const k = await admin.post('/api/integrations/keys').send({ name: 'BI', scopes: ['stores:read'] });
    expect(k.status).toBe(201);
    const key = k.body.key as string;
    expect(key).toMatch(/^rst_live_[0-9a-f]{64}$/);
    const auth = { Authorization: `Bearer ${key}` };
    expect((await request(app).get('/api/stores').set(auth)).status).toBe(200);
    expect((await request(app).post('/api/stores').set(auth).send({ code: 'Z', name: 'Z' })).status).toBe(403);
    expect((await request(app).get('/api/campaigns').set(auth)).status).toBe(403);
    expect((await request(app).get('/api/auth/me').set(auth)).status).toBe(401);
    expect((await request(app).get('/api/integrations/keys').set(auth)).status).toBe(401);
    expect((await request(app).get('/api/system/resources').set(auth)).status).toBe(401);
    const { rows } = await pool.query('SELECT key_hash, last_used_at FROM api_keys WHERE id = $1', [k.body.id]);
    expect(rows[0].key_hash).not.toContain(key);
    expect(rows[0].last_used_at).not.toBeNull();
    // revogada para de funcionar
    await admin.post(`/api/integrations/keys/${k.body.id}/revoke`);
    expect((await request(app).get('/api/stores').set(auth)).status).toBe(401);
  });
  it('ações por chave aparecem na auditoria como "Nome (API: chave)"', async () => {
    const k = await admin.post('/api/integrations/keys').send({ name: 'Relatórios', scopes: ['reports:read'] });
    await request(app).get('/api/reports/coverage?format=csv').set({ Authorization: `Bearer ${k.body.key}` });
    const { rows } = await pool.query(`SELECT user_name FROM audit_logs WHERE action = 'REPORT_EXPORTED' ORDER BY seq DESC LIMIT 1`);
    expect(rows[0].user_name).toMatch(/\(API: Relatórios\)$/);
  });
  it('webhook só aceita HTTPS público', async () => {
    expect((await admin.post('/api/integrations/webhooks').send({ name: 'x', url: 'http://exemplo.com/h', events: ['coverage.computed'] })).status).toBe(400);
    expect((await admin.post('/api/integrations/webhooks').send({ name: 'x', url: 'https://127.0.0.1/h', events: ['coverage.computed'] })).status).toBe(400);
    const ok = await admin.post('/api/integrations/webhooks').send({ name: 'x', url: 'https://exemplo.com/h', events: ['coverage.computed'] });
    expect(ok.status).toBe(201);
    const { rows } = await pool.query('SELECT secret_encrypted FROM webhooks WHERE id = $1', [ok.body.id]);
    expect(rows[0].secret_encrypted).not.toContain(ok.body.secret);
  });
});

describe('gestor da franquia', () => {
  let gestor: any, lojaNova: string;
  it('só o administrador cadastra o gestor; o gestor vê todas as lojas', async () => {
    const r = await admin.post('/api/users').send({ name: 'Gestor', email: 'gestor@teste.local', role: 'FRANCHISE_MANAGER' });
    expect(r.status).toBe(201);
    expect((await coord.post('/api/users').send({ name: 'X', email: 'x@teste.local', role: 'FRANCHISE_MANAGER' })).status).toBe(403);
    gestor = await login((await createUser('FRANCHISE_MANAGER')).email);
    const s = await gestor.get('/api/stores');
    expect(s.body.length).toBeGreaterThanOrEqual(2);
  });
  it('cadastra loja e cria/vincula pessoas, mas não cria administrador', async () => {
    const s = await gestor.post('/api/stores').send({ code: 'G1', name: 'Loja do Gestor' });
    const auto = await gestor.post('/api/stores').send({ name: 'Loja sem código' });
    expect(auto.status).toBe(201);
    expect(auto.body.code).toMatch(/^\d{3}$/);
    expect(s.status).toBe(201);
    lojaNova = s.body.id;
    expect((await gestor.post('/api/users').send({ name: 'Adm', email: 'adm2@teste.local', role: 'ADMIN' })).status).toBe(403);
    const u = await gestor.post('/api/users').send({ name: 'Gerente G1', email: 'gerente.g1@teste.local', role: 'STORE_MANAGER', storeIds: [lojaNova] });
    expect(u.status).toBe(201);
    const outro = await createUser('PROMOTER', { stores: [lojaA] });
    expect((await gestor.post(`/api/stores/${lojaNova}/users`).send({ userId: outro.id })).status).toBe(200);
    const p = await gestor.get(`/api/stores/${lojaNova}/users`);
    expect(p.body.linked.map((x: any) => x.email)).toEqual(expect.arrayContaining(['gerente.g1@teste.local', outro.email]));
  });
  it('vê todos os percursos e não vê auditoria nem integração', async () => {
    expect((await gestor.get('/api/tracking/routes')).status).toBe(200);
    expect((await gestor.get('/api/audit')).status).toBe(403);
    expect((await gestor.get('/api/integration/settings')).status).toBe(403);
  });
});

describe('administração só para o administrador', () => {
  it('diretor e gestor não entram na Administração nem bloqueiam o administrador', async () => {
    const diretor = await login((await createUser('DIRECTOR')).email);
    const gestor = await login((await createUser('FRANCHISE_MANAGER')).email);
    const adm = await createUser('ADMIN');
    for (const who of [diretor, gestor]) {
      expect((await who.get('/api/audit')).status).toBe(403);
      expect((await who.get('/api/system/resources')).status).toBe(403);
      expect((await who.get('/api/integrations/keys')).status).toBe(403);
      expect((await who.post(`/api/users/${adm.id}/block`).send({ blocked: true })).status).toBe(403);
      expect((await who.patch(`/api/users/${adm.id}`).send({ name: 'Trocado' })).status).toBe(403);
      // a lista de pessoas mostra só gerentes e divulgadores (e a própria pessoa)
      const list = await who.get('/api/users');
      expect(list.status).toBe(200);
      expect(list.body.users.some((u: any) => u.role === 'ADMIN')).toBe(false);
    }
    expect((await diretor.post('/api/users').send({ name: 'Adm', email: 'adm3@teste.local', role: 'ADMIN' })).status).toBe(403);
  });
});

describe('visão da loja (Matriz dentro do painel de uma loja)', () => {
  it('o cabeçalho restringe a Matriz a uma loja, sem ampliar o acesso de ninguém', async () => {
    const todas = await admin.get('/api/stores');
    expect(todas.body.length).toBeGreaterThanOrEqual(2);
    const umaSo = await admin.get('/api/stores').set('X-Rastro-Loja', lojaA);
    expect(umaSo.body.map((s: any) => s.id)).toEqual([lojaA]);
    expect((await admin.get(`/api/stores/${lojaB}`).set('X-Rastro-Loja', lojaA)).status).toBe(404);
    // gerente da A não ganha a loja B pelo cabeçalho
    expect((await gerenteA.get(`/api/stores/${lojaB}`).set('X-Rastro-Loja', lojaB)).status).toBe(404);
    // a conta (/api/auth/me) continua com o perfil completo
    const me = await admin.get('/api/auth/me').set('X-Rastro-Loja', lojaA);
    expect(me.body.user.stores).toBe('ALL');
  });
});

describe('localização da loja pelo GPS', () => {
  const now = () => new Date().toISOString();
  it('gerente registra a localização da própria loja; precisão ruim é recusada', async () => {
    const ok = await gerenteA.put(`/api/stores/${lojaA}/location`).send({ lat: -22.91, lng: -43.17, accuracyM: 12, capturedAt: now(), insideStore: true });
    expect(ok.status).toBe(200);
    expect(ok.body.locationInfo.source).toBe('GPS');
    expect(ok.body.locationInfo.accuracyM).toBe(12);
    const bad = await gerenteA.put(`/api/stores/${lojaA}/location`).send({ lat: -22.91, lng: -43.17, accuracyM: 350, capturedAt: now(), insideStore: true });
    expect(bad.status).toBe(400);
    const sem = await gerenteA.put(`/api/stores/${lojaA}/location`).send({ lat: -22.91, lng: -43.17, accuracyM: 10, capturedAt: now() });
    expect(sem.status).toBe(400);
  });
  it('gerente não registra localização de outra loja', async () => {
    expect((await gerenteA.put(`/api/stores/${lojaB}/location`).send({ lat: -22.9, lng: -43.1, accuracyM: 10, capturedAt: now(), insideStore: true })).status).toBe(404);
  });
});

describe('franqueado (várias lojas, área de trabalho da Matriz)', () => {
  let lojaC: string, franq: any, franqId: string;
  beforeAll(async () => {
    lojaC = await createStore('FC');
    const u = await createUser('FRANCHISEE', { stores: [lojaA, lojaC] });
    franqId = u.id;
    franq = await login(u.email);
  });
  it('vê só as próprias lojas e tem a área de trabalho, sem Painel Matriz', async () => {
    const me = await franq.get('/api/auth/me');
    expect(me.body.user.capabilities).toContain('network.view');
    expect(me.body.user.capabilities).not.toContain('matrix.view');
    expect(me.body.user.stores.map((s: any) => s.id).sort()).toEqual([lojaA, lojaC].sort());
    expect((await franq.get('/api/stores')).body.map((s: any) => s.id).sort()).toEqual([lojaA, lojaC].sort());
    expect((await franq.get(`/api/stores/${lojaB}`)).status).toBe(404);
    expect((await franq.get(`/api/campaigns/${campB}`)).status).toBe(404);
    const d = await franq.get('/api/reports/dashboard');
    expect(d.body.stores.map((s: any) => s.id).sort()).toEqual([lojaA, lojaC].sort());
  });
  it('visão da loja vale só para as lojas dele', async () => {
    expect((await franq.get('/api/stores').set('X-Rastro-Loja', lojaC)).body.map((s: any) => s.id)).toEqual([lojaC]);
    expect((await franq.get(`/api/stores/${lojaB}`).set('X-Rastro-Loja', lojaB)).status).toBe(404);
  });
  it('não cadastra loja nem entra na Administração', async () => {
    expect((await franq.post('/api/stores').send({ code: 'FX', name: 'Loja FX' })).status).toBe(403);
    expect((await franq.get('/api/audit')).status).toBe(403);
  });
  it('só o administrador cria franqueado; o franqueado cadastra gerente só nas lojas dele', async () => {
    const r = await admin.post('/api/users').send({ name: 'Franqueado Dois', email: 'franq2@teste.local', role: 'FRANCHISEE', storeIds: [lojaA, lojaB] });
    expect(r.status).toBe(201);
    expect((await franq.post('/api/users').send({ name: 'Outro Franq', email: 'franq3@teste.local', role: 'FRANCHISEE', storeIds: [lojaA] })).status).toBe(403);
    expect((await franq.post('/api/users').send({ name: 'Gerente B', email: 'gb2@teste.local', role: 'STORE_MANAGER', storeIds: [lojaB] })).status).toBe(403);
    const ok = await franq.post('/api/users').send({ name: 'Gerente C', email: 'gc@teste.local', role: 'STORE_MANAGER', storeIds: [lojaC] });
    expect(ok.status).toBe(201);
  });
  it('lista e altera só as pessoas das lojas dele', async () => {
    const list = await franq.get('/api/users');
    const ids = list.body.users.map((u: any) => u.id);
    const all = (await admin.get('/api/users')).body.users;
    const gB = all.find((u: any) => u.stores.length === 1 && u.stores[0].id === lojaB && u.role === 'STORE_MANAGER');
    const gA = all.find((u: any) => u.stores.some((s: any) => s.id === lojaA) && u.role === 'STORE_MANAGER');
    expect(ids).toContain(gA.id);
    expect(ids).not.toContain(gB.id);
    expect((await franq.patch(`/api/users/${gB.id}`).send({ name: 'Mudou' })).status).toBe(404);
    expect((await franq.post(`/api/users/${gB.id}/block`).send({ blocked: true })).status).toBe(404);
    expect((await franq.get(`/api/stores/${lojaA}/users`)).body.available.every((u: any) => u.id !== gB.id)).toBe(true);
  });
  it('trocar lojas de um gerente pelo franqueado não tira as lojas de fora dele', async () => {
    const g = await createUser('STORE_MANAGER', { stores: [lojaA, lojaB] });
    expect((await franq.patch(`/api/users/${g.id}`).send({ storeIds: [lojaC] })).status).toBe(200);
    const { rows } = await pool.query('SELECT store_id FROM user_store_access WHERE user_id = $1 ORDER BY store_id', [g.id]);
    expect(rows.map((r: any) => r.store_id).sort()).toEqual([lojaB, lojaC].sort());
  });
  it('franqueado não se vincula a outra loja sozinho', async () => {
    expect((await franq.patch(`/api/users/${franqId}`).send({ storeIds: [lojaB] })).status).toBe(403);
  });
});
