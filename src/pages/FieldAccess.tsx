import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, BatteryWarning, Download, MapPin, Play, Radio, ShieldCheck, Smartphone, Square } from 'lucide-react';
import { Frame } from './auth/AccessScreens';
import { ApiError, get, post } from '../lib/api';
import { relative } from '../lib/format';
import { apkUrl, nativeBridge, nativeInfo, nativeStatus, type NativeStatus } from '../lib/nativeApp';
import { isIos } from '../components/IosInstallBanner';
import { Badge, Button, ErrorBox, Field, Input, Notice, Spinner, useConfirm, cx } from '../components/ui';
import { TRACCAR_IOS, traccarConfigLink, traccarServerUrl } from '../components/TraccarSetup';
import { FieldNav, useFieldNav } from '../components/FieldNav';
import { Navigation } from 'lucide-react';

/**
 * Divulgador sem login.
 *  - /l/<loja>: link que a loja manda. Android: baixar o app. iPhone: Traccar Client + nome e código aqui mesmo.
 *  - /c: tela do app Android (nome + código). Com o código, o percurso começa; quando vence, volta para cá.
 */
const LOCAL = 'rastro-divulgador';
type Local = { name?: string; traccarId?: string };
const readLocal = (): Local => { try { return JSON.parse(localStorage.getItem(LOCAL) || '{}'); } catch { return {}; } };
const writeLocal = (patch: Local) => { try { localStorage.setItem(LOCAL, JSON.stringify({ ...readLocal(), ...patch })); } catch { /* sem armazenamento */ } };

function remaining(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'vencido';
  const total = Math.ceil(ms / 60_000), h = Math.floor(total / 60), m = total % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

/** Acompanha o acesso aberto pelo código (cookie do aparelho) */
function usePass() {
  const [pass, setPass] = useState<any>(undefined); // undefined = carregando; null = sem acesso
  const refresh = useCallback(async () => {
    try { setPass(await get('/api/field/me')); }
    catch (err) { if (err instanceof ApiError && err.status === 401) setPass(null); }
  }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 15_000); return () => clearInterval(t); }, [refresh]);
  return { pass, setPass, refresh };
}

function CodeForm({ platform, onDone, endedReason }: { platform: 'ANDROID_APP' | 'TRACCAR_CLIENT'; onDone: (r: any) => void; endedReason?: string | null }) {
  const [name, setName] = useState(readLocal().name ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const nameErr = name.trim().length < 2 ? 'Digite seu nome (pelo menos 2 letras).' : null;
  const codeErr = code.length !== 6 ? `O código tem 6 números (faltam ${6 - code.length}).` : null;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // Botão sempre ativo: ao tocar, mostra no próprio campo o que falta (antes ficava apagado sem dizer por quê)
    setTried(true);
    if (nameErr || codeErr) return;
    setBusy(true); setError(null);
    try {
      const app = nativeInfo();
      const r = await post('/api/field/redeem', {
        name, code: code.replace(/\D/g, ''), platform,
        ...(platform === 'ANDROID_APP' ? { installId: app?.installId, deviceName: app?.device, appVersion: app?.version } : { traccarId: readLocal().traccarId }),
      });
      writeLocal({ name: name.trim(), ...(r.traccar?.identifier ? { traccarId: r.traccar.identifier } : {}) });
      onDone(r);
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Não foi possível entrar. Tente de novo.'); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {endedReason && <Notice tone="warn" icon={<AlertTriangle className="size-4" />}>{endedReason}. Para continuar, peça um código novo para a loja.</Notice>}
      {error && <ErrorBox>{error}</ErrorBox>}
      <Field label="Seu nome" error={tried ? nameErr : null}><Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Nome e sobrenome" maxLength={60} /></Field>
      <Field label="Código da loja" hint="6 números. A loja passa o código do dia." error={tried ? codeErr : null}>
        <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className="text-center text-2xl tracking-[0.4em] tabular" />
      </Field>
      <Button type="submit" variant="primary" className="w-full h-12" icon={<Play className="size-5" />} loading={busy}>Começar percurso</Button>
      <p className="text-xs text-ink-3 flex gap-2"><ShieldCheck className="size-4 shrink-0 text-ok" />A localização só é registrada durante o percurso e para quando você finaliza ou o código vence.</p>
    </form>
  );
}

function Running({ pass, onFinish, busy, extra }: { pass: any; onFinish: () => void; busy: boolean; extra?: React.ReactNode }) {
  const nav = useFieldNav(pass);
  const [navOpen, setNavOpen] = useState(false);
  const car = pass.promoterKind === 'SOUND_CAR';
  const navButton = nav?.active && (
    <Button variant={car ? 'primary' : 'secondary'} className="w-full h-12" icon={<Navigation className="size-5" />} onClick={() => setNavOpen(true)}>
      Abrir mapa de navegação
    </Button>
  );
  const lastAt = pass.lastPointReceivedAt ? new Date(pass.lastPointReceivedAt).getTime() : null;
  const silent = lastAt === null ? Date.now() - new Date(pass.startedAt).getTime() > 3 * 60_000 : Date.now() - lastAt > 5 * 60_000;
  return (
    <div className="space-y-4">
      {navOpen && nav?.active && <FieldNav nav={nav} onClose={() => setNavOpen(false)} />}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-ink-3">Olá, {pass.promoterName.split(' ')[0]}</div>
          <div className="font-semibold text-ink">{pass.campaign.name}</div>
          <div className="text-xs text-ink-3">{pass.store.name}{car ? ' · Carro de som' : ''}</div>
        </div>
        <Badge tone={silent ? 'warn' : 'info'}>{silent ? 'Sem posições recentes' : 'Percurso em andamento'}</Badge>
      </div>
      <div className={cx('rounded-2xl border p-5 text-center', silent ? 'border-warn/40 bg-warn/8' : 'border-info/40 bg-info/8')}>
        <Radio className={cx('size-8 mx-auto', silent ? 'text-warn' : 'text-info')} />
        <div className="mt-2 text-sm text-ink">Seu percurso está sendo registrado.</div>
        <div className="text-xs text-ink-3 mt-1">Última posição recebida: {pass.lastPointReceivedAt ? relative(pass.lastPointReceivedAt) : 'nenhuma ainda'}</div>
      </div>
      <div className="grid grid-cols-2 gap-3 text-center">
        <div className="rounded-xl bg-panel-2 border border-line p-3"><div className="text-lg font-semibold tabular">{pass.pointsCount}</div><div className="text-[11px] text-ink-3">posições registradas</div></div>
        <div className="rounded-xl bg-panel-2 border border-line p-3"><div className="text-lg font-semibold tabular">{remaining(pass.expiresAt)}</div><div className="text-[11px] text-ink-3">até o código vencer</div></div>
      </div>
      {car && navButton}
      {car && nav?.area && <p className="text-xs text-ink-3 -mt-2">Se sair da área da campanha, o celular avisa{nativeBridge() ? ', mesmo com a tela apagada' : ' enquanto o mapa estiver aberto'}.</p>}
      {extra}
      {!car && navButton}
      <Button variant="danger" className="w-full h-12" icon={<Square className="size-5" />} loading={busy} onClick={onFinish}>Finalizar percurso</Button>
    </div>
  );
}

// ---------------------------------------------------------------- app Android (/c)
export function FieldAppPage() {
  const native = nativeBridge();
  const confirm = useConfirm();
  const { pass, setPass, refresh } = usePass();
  const [nst, setNst] = useState<NativeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const active = pass?.active;

  // O serviço do Android segue o acesso: liga enquanto vale, desliga quando acaba
  useEffect(() => {
    if (!native || pass === undefined) return;
    const st = nativeStatus();
    if (active && (!st?.tracking || st.sessionId !== pass.sessionId)) startNative(pass);
    if (!active && st?.tracking) native.stop();
  }, [active, pass?.sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!native) return;
    const tick = () => {
      const st = nativeStatus();
      setNst(st);
      if (st?.ended && active) refresh();
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, [native, active, refresh]);

  function startNative(p: any) {
    const b = native as any;
    const ok = typeof b.startUntil === 'function' ? b.startUntil(p.sessionId, new Date(p.expiresAt).getTime()) : b.start(p.sessionId);
    return ok;
  }

  async function finish() {
    if (!(await confirm.ask('Finalizar percurso', 'Finalizar o percurso agora? Para começar outro, você vai precisar de um código da loja.', 'Finalizar percurso', true))) return;
    setBusy(true);
    try { native?.stop(); setPass(await post('/api/field/finish', {})); }
    catch (err) { /* sem internet: o app para o GPS e o servidor fecha no vencimento */ native?.stop(); refresh(); }
    finally { setBusy(false); }
  }

  return (
    <Frame>
      {confirm.element}
      {pass === undefined ? <Spinner /> : active ? (
        <Running pass={pass} busy={busy} onFinish={finish} extra={native && nst && <>
          {nst.lastError && <Notice tone="warn" icon={<AlertTriangle className="size-4" />}>{nst.lastError}</Notice>}
          {(!nst.permission || !nst.gpsEnabled) && <div className="flex flex-wrap gap-2">
            {!nst.permission && <Button onClick={() => native.openAppSettings()}>Permitir a localização</Button>}
            {!nst.gpsEnabled && <Button onClick={() => native.openLocationSettings()}>Ligar a localização</Button>}
          </div>}
          {nst.batteryOptimized && <Notice tone="warn" icon={<BatteryWarning className="size-4" />}>
            <div>A economia de bateria pode pausar o GPS.</div>
            <Button className="mt-2" onClick={() => native.requestBatteryExemption()}>Permitir uso sem restrição de bateria</Button>
          </Notice>}
          {nst.pending > 0 && <div className="text-xs text-ink-3">{nst.pending} posição(ões) guardadas no celular, enviando...</div>}
          <Notice tone="info" icon={<Smartphone className="size-4" />}>Pode apagar a tela e guardar o celular. Só não feche o app pela lista de apps abertos.</Notice>
        </>} />
      ) : (
        <div className="space-y-4">
          <div className="text-center">
            <h1 className="text-lg font-semibold text-ink">Começar percurso</h1>
            <p className="text-sm text-ink-3 mt-1">Digite seu nome e o código que a loja passou.</p>
          </div>
          {!native && (/Android/i.test(navigator.userAgent)
            ? <Notice tone="warn" icon={<Smartphone className="size-4" />}>Pelo navegador o GPS para quando a tela apaga. <a href="/app" className="font-semibold underline">Baixe o app do RASTRO</a> e digite o código por lá.</Notice>
            : <Notice tone="warn" icon={<Smartphone className="size-4" />}>Esta tela é do app Android do RASTRO. No iPhone, abra o link que a loja enviou.</Notice>)}
          <CodeForm platform="ANDROID_APP" endedReason={pass?.endReason} onDone={(r) => { setPass(r.pass); if (native) startNative(r.pass); }} />
        </div>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- link da loja (/l/:code)
export function StoreLinkPage() {
  const { code } = useParams();
  const [store, setStore] = useState<any>(undefined);
  const ios = isIos();
  const android = /Android/i.test(navigator.userAgent);
  const { pass, setPass, refresh } = usePass();
  const [configure, setConfigure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  useEffect(() => { get(`/api/field/store/${encodeURIComponent(code ?? '')}`).then(setStore, () => setStore(null)); }, [code]);
  // Dentro do app Android, o link leva direto para a tela do código
  useEffect(() => { if (nativeBridge()) window.location.replace('/c'); }, []);

  async function finish() {
    if (!(await confirm.ask('Finalizar percurso', 'Finalizar o percurso agora? Depois você pode desligar o rastreamento no Traccar Client.', 'Finalizar percurso', true))) return;
    setBusy(true);
    try { setPass(await post('/api/field/finish', {})); } catch { refresh(); } finally { setBusy(false); }
  }

  if (store === undefined) return <Frame><Spinner /></Frame>;
  if (store === null) return <Frame><ErrorBox>Loja não encontrada. Confira o link que a loja enviou.</ErrorBox></Frame>;

  const traccarId = readLocal().traccarId;
  async function showConfig() {
    setBusy(true);
    try {
      const r = await post('/api/field/traccar-config', {});
      writeLocal({ traccarId: r.identifier });
      setConfigure(r.identifier);
    } catch (err) { if (err instanceof ApiError && err.status === 409) refresh(); }
    finally { setBusy(false); }
  }
  // Enquanto o Traccar Client não mandou nenhuma posição, a configuração fica aberta na tela
  const needsConfig = !!pass?.active && pass.platform === 'TRACCAR_CLIENT' && !pass.lastPointReceivedAt;
  // Some assim que chega a primeira posição (inclusive logo depois de digitar o código)
  const configId = needsConfig ? (configure ?? traccarId ?? null) : null;
  const traccarBox = (id: string, first: boolean) => (
    <div className="rounded-xl border border-line bg-panel-2 p-4 space-y-3 text-sm">
      <div className="font-semibold text-ink">{first ? 'Falta só configurar o Traccar Client' : 'Configuração do Traccar Client'}</div>
      <a href={traccarConfigLink(id)} className="block"><Button variant="primary" className="w-full h-11" icon={<Radio className="size-4" />}>Configurar o Traccar Client</Button></a>
      <p className="text-xs text-ink-3">O botão abre o app já preenchido. Depois, no app, permita a localização <strong>"Sempre"</strong> e <strong>ligue o rastreamento</strong>. Se o botão não abrir o app, preencha à mão:</p>
      <div className="text-xs">Identificador do dispositivo: <code className="font-semibold text-ink break-all">{id}</code></div>
      <div className="text-xs">URL do servidor: <code className="font-semibold text-ink break-all">{traccarServerUrl()}</code></div>
    </div>
  );

  return (
    <Frame>
      {confirm.element}
      <div className="space-y-5">
        <div className="text-center">
          <div className="mx-auto size-12 rounded-2xl bg-amarelo text-grafite flex items-center justify-center"><MapPin className="size-6" /></div>
          <h1 className="mt-3 text-lg font-semibold text-ink">{store.name}</h1>
          <p className="text-sm text-ink-3 mt-1">Registro do percurso da panfletagem</p>
        </div>

        {ios || (!android && pass?.active) ? (
          pass === undefined ? <Spinner /> : pass?.active ? (
            <Running pass={pass} busy={busy} onFinish={finish} extra={<>
              {configId && traccarBox(configId, true)}
              {!configId && needsConfig && (
                <div className="rounded-xl border border-line bg-panel-2 p-4 space-y-2 text-sm">
                  <div className="font-semibold text-ink">O Traccar Client ainda não mandou nenhuma posição</div>
                  <p className="text-xs text-ink-3">Toque abaixo para ver a configuração do app (endereço do servidor e identificador deste celular).</p>
                  <Button variant="primary" className="w-full" icon={<Radio className="size-4" />} loading={busy} onClick={showConfig}>Mostrar a configuração do Traccar Client</Button>
                </div>
              )}
              {!configId && <Notice tone="info" icon={<Smartphone className="size-4" />}>Deixe o <strong>rastreamento ligado no Traccar Client</strong>. Pode apagar a tela e guardar o celular. Não feche o app pela lista de apps abertos.</Notice>}
              {!configId && !needsConfig && <details className="text-xs text-ink-3"><summary className="cursor-pointer">Configurar o Traccar Client de novo</summary><div className="mt-2">{traccarId ? traccarBox(traccarId, false) : <Button onClick={showConfig} loading={busy}>Mostrar a configuração</Button>}</div></details>}
            </>} />
          ) : (
            <div className="space-y-4">
              <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink-2">
                <li>Instale o app gratuito <a className="underline font-medium" href={TRACCAR_IOS} target="_blank" rel="noreferrer">Traccar Client</a> (App Store). Não precisa de cadastro.</li>
                <li>Volte para esta página, digite seu nome e o código da loja.</li>
                {!traccarId && <li>Toque em <strong>Configurar o Traccar Client</strong> (só na primeira vez).</li>}
              </ol>
              <CodeForm platform="TRACCAR_CLIENT" endedReason={pass?.endReason} onDone={(r) => { setConfigure(r.traccar?.configure ? r.traccar.identifier : null); setPass(r.pass); }} />
            </div>
          )
        ) : android ? (
          <div className="space-y-4">
            <a href={apkUrl()} className="block"><Button variant="primary" className="w-full h-12" icon={<Download className="size-5" />}>Baixar o app do RASTRO</Button></a>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink-2">
              <li>Toque em <strong>Baixar o app</strong> e abra o arquivo <strong>rastro.apk</strong>. Se o celular pedir, ative <strong>Permitir desta fonte</strong> e toque em <strong>Instalar</strong>.</li>
              <li>Abra o RASTRO, digite <strong>seu nome</strong> e o <strong>código da loja</strong>.</li>
              <li>Permita a <strong>localização "o tempo todo"</strong> e as <strong>notificações</strong>.</li>
              <li>Pode guardar o celular. Para terminar, abra o app e toque em <strong>Finalizar percurso</strong>.</li>
            </ol>
            <p className="text-xs text-ink-3">Já tem o app? É só abrir e digitar o código novo.</p>
          </div>
        ) : (
          <Notice tone="info" icon={<Smartphone className="size-4" />}>Abra este link no celular do divulgador. No Android, ele baixa o app do RASTRO. No iPhone, usa o app gratuito Traccar Client.</Notice>
        )}
      </div>
    </Frame>
  );
}
