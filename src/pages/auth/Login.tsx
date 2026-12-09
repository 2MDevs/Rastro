import { FormEvent, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Mail, Lock, Eye, EyeOff, ArrowRight, ShieldCheck, ArrowLeft, AlertCircle } from 'lucide-react';
import { ApiError, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Logo } from '../../brand/Logo';
import { Button, Checkbox, ErrorBox, Notice } from '../../components/ui';

// O mapa (MapLibre) carrega depois do formulário, para a tela abrir rápido
const LoginMap = lazy(() => import('./LoginMap'));
const FLYERS_PER_KM = 140; // igual ao LoginMap (fica aqui para não carregar o mapa junto com o formulário)
const nf = new Intl.NumberFormat('pt-BR');

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/** Ilustração (decorativa, sem dados) que aparece enquanto o mapa real carrega, ou se ele não carregar:
 *  um bairro visto de longe, com os trechos que os panfleteiros já percorreram */
const ILLU = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const W = 1600, H = 1000, cols = 34, rows = 24;
  const xs = Array.from({ length: cols + 1 }, (_, i) => i * (W / cols) + (rnd() - 0.5) * 14);
  const ys = Array.from({ length: rows + 1 }, (_, j) => j * (H / rows) + (rnd() - 0.5) * 12);
  const P = (i: number, j: number) => `${(xs[i] + j * 1.6).toFixed(1)} ${(ys[j] + i * 0.9).toFixed(1)}`;
  const streets: string[] = [];
  for (let j = 0; j <= rows; j++) streets.push(`M${P(0, j)} L${P(cols, j)}`);
  for (let i = 0; i <= cols; i++) streets.push(`M${P(i, 0)} L${P(i, rows)}`);
  // percursos: andam quadra a quadra pelas ruas
  const walk = (i: number, j: number, steps: number) => {
    let d = `M${P(i, j)}`, dir = Math.floor(rnd() * 4);
    const pts: [number, number][] = [P(i, j).split(' ').map(Number) as [number, number]];
    for (let k = 0; k < steps; k++) {
      if (rnd() < 0.35) dir = (dir + (rnd() < 0.5 ? 1 : 3)) % 4;
      const ni = i + [1, 0, -1, 0][dir], nj = j + [0, 1, 0, -1][dir];
      if (ni < 1 || nj < 1 || ni > cols - 1 || nj > rows - 1) { dir = (dir + 2) % 4; continue; }
      i = ni; j = nj; d += ` L${P(i, j)}`;
      pts.push(P(i, j).split(' ').map(Number) as [number, number]);
    }
    return { d, pts };
  };
  // cada pessoa aparece longe do cartão, do topo e dos números (a 3 primeiras também cabem no celular)
  const anchors: [number, number][] = [[660, 250], [930, 330], [780, 420], [380, 330], [1260, 330], [240, 600], [1360, 640]];
  const done = anchors.map(([ax, ay]) => {
    const w = walk(Math.round(ax / (W / cols)) + Math.floor(rnd() * 5) - 2, Math.round(ay / (H / rows)) + Math.floor(rnd() * 5) - 2, 28);
    const [x, y] = w.pts.reduce((b, p) => (Math.hypot(p[0] - ax, p[1] - ay) < Math.hypot(b[0] - ax, b[1] - ay) ? p : b));
    return { d: w.d, x, y };
  });
  const plan = walk(17, 8, 30).d;
  return { W, H, streets, done, plan };
})();

// Pessoas fictícias (a tela de login é pública): mesmas do mapa ao vivo
const CREW_ILLU = [
  { name: 'Ana', color: '#F6D35C' }, { name: 'Bruno', color: '#8FD3C1' }, { name: 'Carla', color: '#F0A27A' }, { name: 'Diego', color: '#A9B8F5' },
  { name: 'Eduarda', color: '#E7A6D3' }, { name: 'Felipe', color: '#B8D98A' }, { name: 'Gabi', color: '#F5C27A' },
];

/** Etiqueta com avatar e nome, com a ponta no fim do percurso */
function CrewPin({ x, y, person }: { x: number; y: number; person: { name: string; color: string } }) {
  const w = 44 + person.name.length * 9.5;
  return (
    <g transform={`translate(${x} ${y}) scale(1.35)`}>
      <circle r="6" fill="#F4F2EA" stroke="#0B0B0A" strokeWidth="3" />
      <path d="M0 -6 V-16" stroke="#F4F2EA" strokeOpacity=".5" strokeWidth="2" />
      <g transform={`translate(${-w / 2} -48)`}>
        <rect width={w} height="32" rx="16" fill="#141413" fillOpacity=".9" stroke="#FFFFFF" strokeOpacity=".12" />
        <circle cx="16" cy="16" r="12" fill={person.color} />
        <circle cx="16" cy="13" r="4.4" fill="#151514" fillOpacity=".78" />
        <path d="M7.5 25c1.4-4.2 4.6-5.6 8.5-5.6s7.1 1.4 8.5 5.6" fill="#151514" fillOpacity=".78" />
        <text x="34" y="21" fill="#F4F2EA" fontSize="14" fontWeight="600" fontFamily="Poppins, system-ui, sans-serif">{person.name}</text>
      </g>
    </g>
  );
}

function FieldMap() {
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${ILLU.W} ${ILLU.H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width={ILLU.W} height={ILLU.H} fill="#1A1A18" />
      <g stroke="#2A2925" strokeWidth="2" fill="none">{ILLU.streets.map((d, k) => <path key={k} d={d} />)}</g>
      <g stroke="#34332D" strokeWidth="7" fill="none" strokeLinecap="round">
        <path d="M-40 760 C 400 700, 800 520, 1640 380" /><path d="M520 -40 C 560 300, 470 640, 600 1040" /><path d="M1180 -40 C 1120 400, 1260 700, 1200 1040" />
      </g>
      <g stroke="#F6D35C" strokeWidth="3" fill="none" strokeLinejoin="round" strokeLinecap="round" opacity=".55">{ILLU.done.map((w, k) => <path key={k} d={w.d} />)}</g>
      <path d={ILLU.plan} stroke="#F4F2EA" strokeWidth="2.5" strokeDasharray="2 8" strokeLinecap="round" fill="none" opacity=".6" />
      {ILLU.done.map((w, k) => <CrewPin key={k} x={w.x} y={w.y} person={CREW_ILLU[k % CREW_ILLU.length]} />)}
    </svg>
  );
}

/** Campo com nome visível acima (não some ao digitar) */
function Field({ label, icon, invalid, children }: { label: string; icon: React.ReactNode; invalid?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-[#DCDAD2] mb-1.5">{label}</span>
      <div className={`flex items-center gap-2.5 h-[52px] lg:h-12 rounded-lg lg:rounded-md border bg-[#151513] px-3.5 text-white transition-[border-color,box-shadow] focus-within:border-amarelo focus-within:shadow-[0_0_0_3px_rgba(246,211,92,.25)] ${invalid ? 'border-[#E5604D]' : 'border-[#2E2D29]'}`}>
        <span className="text-[#77746B]">{icon}</span>
        {children}
      </div>
    </label>
  );
}

function Stat({ value, unit, label, className = '' }: { value: string; unit?: string; label: string; className?: string }) {
  return (
    <div className={`rounded-xl border border-white/10 bg-[#141413]/70 backdrop-blur-md px-3 py-2 sm:px-4 sm:py-2.5 text-right ${className}`}>
      <div className="text-[17px] sm:text-[22px] font-semibold leading-none text-white tabular-nums">{value}{unit && <span className="ml-1 text-[12px] sm:text-[13px] font-medium text-amarelo">{unit}</span>}</div>
      <div className="mt-1 text-[10px] sm:text-[11px] uppercase tracking-[.08em] text-[#A8A497]">{label}</div>
    </div>
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p id="login-erro" role="alert" className="flex items-start gap-1.5 mt-1.5 text-[12.5px] leading-snug text-[#F08B7A]">
      <AlertCircle className="size-4 shrink-0 mt-px" />{children}
    </p>
  );
}

// 16px no celular: o iPhone não dá zoom ao tocar no campo
const inputCls = 'flex-1 min-w-0 bg-transparent text-white placeholder:text-[#6F6C64] text-base lg:text-[15px] outline-none';
const primaryCls = 'w-full h-[54px] lg:h-[50px] rounded-lg lg:rounded-md text-base lg:text-[15px] font-semibold hover:bg-[#FFE27A]';
const linkCls = 'text-[13px] text-[#F4F2EA] lg:text-[#9D9A90] hover:text-amarelo';

const PENDING_KEY = 'rastro-login-codigo';
function readPending(): { email: string; challenge: any } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    // o código vale 10 minutos
    return v && v.challenge?.challengeToken && Date.now() - (v.at ?? 0) < 10 * 60_000 ? v : null;
  } catch { return null; }
}
function writePending(v: { email: string; challenge: any } | null) {
  try { if (v) sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...v, at: Date.now() })); else sessionStorage.removeItem(PENDING_KEY); } catch { /* ok */ }
}

export default function Login() {
  const { refresh } = useAuth();
  // O passo do código fica guardado nesta aba: no celular, a pessoa sai para o e-mail ver o código e,
  // se a tela recarregar ao voltar, continua no mesmo código (antes pedia login de novo e o código mudava).
  const saved = readPending();
  const [step, setStep] = useState<'login' | 'code' | 'forgot'>(saved ? 'code' : 'login');
  const [email, setEmail] = useState(saved?.email ?? '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  // valores da ilustração até o mapa ao vivo começar a contar (o mapa já abre com ~6 percursos feitos)
  const [stats, setStats] = useState({ km: 15.6, people: 7 });
  // Login em dois passos: primeiro o e-mail (confere se o usuário existe), depois a senha
  const [identified, setIdentified] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<any>(saved?.challenge ?? null);
  const [code, setCode] = useState('');
  // Celular da própria pessoa: já vem marcado (no computador continua desmarcado)
  const [trust, setTrust] = useState(() => /Android|iPhone|iPad|RastroAndroid/i.test(navigator.userAgent));
  const [resendIn, setResendIn] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);
  useEffect(() => { if (identified) passwordRef.current?.focus(); }, [identified]);

  const fail = (err: unknown) => setError(err instanceof ApiError ? err.message : 'Não foi possível entrar agora.');

  async function submitLogin(e: FormEvent) {
    e.preventDefault();
    // O botão fica sempre amarelo cheio (desativado ele parecia quebrado): a falta de dado vira aviso no campo
    setInfo(null);
    if (!identified) {
      if (!email.trim()) { setError('Digite o seu e-mail para continuar.'); return; }
      setBusy(true); setError(null);
      try {
        await post('/api/auth/check-email', { email: email.trim() });
        setIdentified(true);
      } catch (err) { fail(err); } finally { setBusy(false); }
      return;
    }
    if (!password) { setError('Digite a sua senha para entrar.'); return; }
    setBusy(true); setError(null);
    try {
      const r = await post('/api/auth/login', { email: email.trim(), password });
      if (r.require2FA) {
        setChallenge(r);
        writePending({ email: email.trim(), challenge: r });
        setResendIn(r.resendAfterSeconds ?? 60);
        setCode('');
        setStep('code');
      } else {
        await refresh();
      }
    } catch (err) { fail(err); } finally { setBusy(false); }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await post('/api/auth/verify-2fa', { challengeToken: challenge.challengeToken, code, trustDevice: trust });
      writePending(null);
      await refresh();
    } catch (err) {
      fail(err);
      if (err instanceof ApiError && (err.code === 'CODE_INVALIDATED' || /expirou|Volte e entre/i.test(err.message))) { writePending(null); setStep('login'); setPassword(''); }
    } finally { setBusy(false); }
  }

  async function resend() {
    setError(null);
    try {
      const r = await post('/api/auth/resend-2fa', { challengeToken: challenge.challengeToken });
      setResendIn(r.resendAfterSeconds ?? 60);
      setInfo(`Enviamos um novo código para ${r.maskedEmail}.`);
    } catch (err) { fail(err); }
  }

  async function submitForgot(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await post('/api/auth/forgot-password', { email });
      setInfo(r.message);
      setStep('login');
    } catch (err) { fail(err); } finally { setBusy(false); }
  }

  const title = step === 'code' ? 'Confirme que é você.' : step === 'forgot' ? 'Vamos criar uma nova senha.' : 'Bom te ver de novo.';
  // o erro aparece embaixo do campo do passo atual
  const emailError = step === 'login' && !identified && !!error;
  const passwordError = step === 'login' && identified && !!error;

  return (
    <div className="relative min-h-full flex flex-col bg-[#0B0B0A] text-[#F4F2EA] overflow-hidden" data-theme="dark">
      {/* Fundo: ilustração enquanto o mapa real carrega (e se ele não carregar) */}
      <div className="absolute inset-0" aria-hidden="true"><FieldMap /></div>
      <Suspense fallback={null}><LoginMap onStats={setStats} /></Suspense>
      {/* Escurece as bordas e o rodapé para o cartão e o texto ficarem legíveis */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(11,11,10,0)_0%,rgba(11,11,10,.35)_55%,rgba(11,11,10,.85)_100%)]" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-[linear-gradient(180deg,rgba(11,11,10,0)_0%,rgba(11,11,10,.75)_70%,#0B0B0A_100%)]" aria-hidden="true" />

      {/* Topo: marca e legenda do mapa */}
      <header className="relative z-10 flex items-start justify-between gap-4 px-6 pt-[max(1.5rem,env(safe-area-inset-top))] lg:px-10 lg:pt-8">
        <Logo height={28} className="text-white" />
        {/* Números da simulação, contando junto com o mapa */}
        <div className={`flex gap-2 sm:gap-3`} aria-hidden="true">
          <Stat value={stats.km.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} unit="km" label="percorridos" />
          <Stat value={nf.format(Math.round(stats.km * FLYERS_PER_KM))} label="panfletos" />
          <Stat value={String(stats.people)} label="em campo" className="hidden sm:block" />
        </div>
      </header>

      {/* Cartão de login: centralizado no rodapé (no celular vira uma folha presa embaixo) */}
      <main className="relative z-10 mt-auto flex justify-center sm:px-6 sm:pb-10 lg:pb-14">
        <div className="w-full sm:max-w-[440px] rounded-t-3xl sm:rounded-2xl border-t sm:border border-white/10 bg-[#141413]/75 backdrop-blur-xl shadow-[0_30px_80px_rgba(0,0,0,.55)] px-6 pt-7 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-8">
          <h1 className="text-[26px] sm:text-[28px] leading-[1.15] font-semibold tracking-[-0.01em] text-white">{title}</h1>

          {step === 'login' && (
            <form onSubmit={submitLogin} className="mt-2.5" noValidate>
              <p className="text-[#9D9A90] text-sm lg:text-[15px] mb-6 lg:mb-8 max-w-[340px]">
                {identified ? 'Agora digite a sua senha.' : 'Entre para planejar territórios e acompanhar suas equipes em campo.'}
              </p>
              {info && <div className="mb-4"><Notice tone="ok">{info}</Notice></div>}
              <div className="space-y-3.5 lg:space-y-4">
                <div>
                  <Field label="E-mail" icon={<Mail className="size-[18px]" />} invalid={emailError}>
                    <input ref={emailRef} className={inputCls} type="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="nome@empresa.com.br"
                      value={email} onChange={(e) => { setEmail(e.target.value); if (identified) { setIdentified(false); setPassword(''); } if (error) setError(null); }}
                      required aria-invalid={emailError} aria-describedby={emailError ? 'login-erro' : undefined} />
                    {identified && (
                      <button type="button" onClick={() => { setIdentified(false); setPassword(''); setError(null); setTimeout(() => emailRef.current?.focus()); }} className="text-[13px] text-[#9D9A90] hover:text-amarelo">Trocar</button>
                    )}
                  </Field>
                  {emailError && <FieldError>{error}</FieldError>}
                </div>
                {identified && (
                  <div>
                    <Field label="Senha" icon={<Lock className="size-[18px]" />} invalid={passwordError}>
                      <input ref={passwordRef} className={inputCls} type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="••••••••"
                        value={password} onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }} required aria-invalid={passwordError} aria-describedby={passwordError ? 'login-erro' : undefined} />
                      <button type="button" onClick={() => setShow((s) => !s)} className="text-[#77746B] hover:text-white" aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>
                        {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                      </button>
                    </Field>
                    {passwordError && <FieldError>{error}</FieldError>}
                  </div>
                )}
              </div>
              <div className="flex justify-end mt-2 mb-5 lg:mb-6">
                <button type="button" onClick={() => { setStep('forgot'); setError(null); setInfo(null); }} className={linkCls}>Esqueceu a senha?</button>
              </div>
              <Button type="submit" variant="primary" loading={busy} className={primaryCls}>
                {identified ? 'Entrar' : 'Continuar'} <ArrowRight className="size-[18px]" />
              </Button>
              <p className="mt-5 text-[13px] text-[#9D9A90] text-center">Ainda não tem acesso? Peça ao gestor da sua equipe.</p>
            </form>
          )}

          {step === 'code' && challenge && (
            <form onSubmit={submitCode} className="mt-2.5 space-y-4">
              <div className="flex items-start gap-3 text-sm text-[#9D9A90] mb-6">
                <ShieldCheck className="size-5 text-amarelo shrink-0 mt-0.5" />
                <p>{challenge.firstAccess ? 'Primeiro acesso: ' : 'Dispositivo novo: '}enviamos um código de 6 números para <strong className="text-white font-medium">{challenge.maskedEmail}</strong>. Ele vale por {challenge.expiresInMinutes ?? 10} minutos.</p>
              </div>
              {info && <Notice tone="ok">{info}</Notice>}
              {error && <ErrorBox>{error}</ErrorBox>}
              <input ref={codeRef} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                className="w-full h-16 rounded-lg border border-[#2E2D29] bg-[#151513] text-center text-3xl tracking-[0.5em] font-semibold text-white outline-none transition-[border-color,box-shadow] focus:border-amarelo focus:shadow-[0_0_0_3px_rgba(246,211,92,.25)]"
                aria-label="Código de verificação" placeholder="••••••" />
              <div className="rounded-lg border border-[#2E2D29] bg-[#151513] p-3">
                <Checkbox checked={trust} onChange={setTrust} label={<span className="text-white">Confiar neste dispositivo por 30 dias</span>}
                  description="Use só no seu computador ou celular. Em aparelhos compartilhados, deixe desmarcado." />
              </div>
              <Button type="submit" variant="primary" loading={busy} className={primaryCls} disabled={code.length !== 6}>Confirmar código</Button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="inline-flex items-center gap-1 text-[#9D9A90] hover:text-white" onClick={() => { writePending(null); setStep('login'); setError(null); setInfo(null); }}><ArrowLeft className="size-4" /> Voltar</button>
                <button type="button" disabled={resendIn > 0} onClick={resend} className="text-[#F4F2EA] underline underline-offset-4 hover:text-amarelo disabled:no-underline disabled:text-[#6F6C64]">
                  {resendIn > 0 ? `Reenviar em ${resendIn}s` : 'Reenviar código'}
                </button>
              </div>
            </form>
          )}

          {step === 'forgot' && (
            <form onSubmit={submitForgot} className="mt-2.5 space-y-4">
              <p className="text-[#9D9A90] text-sm lg:text-[15px] mb-6">Informe o seu e-mail. Se ele estiver cadastrado, você vai receber um link (válido por 30 minutos) para criar uma nova senha.</p>
              {error && <ErrorBox>{error}</ErrorBox>}
              <Field label="E-mail" icon={<Mail className="size-[18px]" />}>
                <input className={inputCls} type="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="nome@empresa.com.br" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </Field>
              <Button type="submit" variant="primary" loading={busy} className={primaryCls} disabled={!email}>Enviar link</Button>
              <button type="button" className="inline-flex items-center gap-1 text-sm text-[#9D9A90] hover:text-white" onClick={() => { setStep('login'); setError(null); }}><ArrowLeft className="size-4" /> Voltar ao login</button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
