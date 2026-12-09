import { FormEvent, useEffect, useRef, useState } from 'react';
import { Mail, Lock, Eye, EyeOff, ArrowRight, ShieldCheck, ArrowLeft, AlertCircle } from 'lucide-react';
import { ApiError, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Logo } from '../../brand/Logo';
import { Button, Checkbox, ErrorBox, Notice } from '../../components/ui';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/** Pin do mapa ilustrativo (o símbolo da marca, com o furo na cor do fundo) */
function MapPin({ x, y, w, color }: { x: number; y: number; w: number; color: string }) {
  const h = (w * 52) / 40;
  return (
    <svg x={x} y={y} width={w} height={h} viewBox="0 0 40 52">
      <path d="M20 1C9.5 1 1 9.3 1 19.7 1 33 20 51 20 51s19-18 19-31.3C39 9.3 30.5 1 20 1Z" fill={color} />
      <circle cx="20" cy="19" r="7.5" fill="none" stroke="#1E1D1A" strokeWidth="4" />
      <path d="M11 32 29 10" stroke="#1E1D1A" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

/** Mapa ilustrativo (decorativo, sem dados): rota feita em amarelo cheio, rota planejada tracejada */
function FieldMap({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 390 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="390" height="300" fill="#1E1D1A" />
        <g stroke="#2F2E29" strokeWidth="9" fill="none" strokeLinecap="round"><path d="M-20 110 C120 90 220 170 410 130" /><path d="M90 -20 C110 120 70 220 120 320" /><path d="M300 -20 C280 120 330 220 300 320" /></g>
        <g stroke="#282722" strokeWidth="3" fill="none"><path d="M-20 210H410" /><path d="M200 -20V320" /><path d="M0 0 390 300" /></g>
        <path d="M20 290 C110 260 140 200 190 170 S280 120 310 70 S360 20 380 0" stroke="#F6D35C" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M40 60 C110 90 150 140 210 150 S300 220 370 260" stroke="#F6D35C" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" fill="none" opacity=".7" />
        <circle cx="190" cy="170" r="30" fill="#F6D35C" opacity=".1" />
        <MapPin x={179} y={142} w={22} color="#F6D35C" />
        <MapPin x={303} y={50} w={16} color="#F4F2EA" />
      </svg>
    );
  }
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 640 728" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="640" height="728" fill="#1E1D1A" />
      <g stroke="#2F2E29" strokeWidth="10" fill="none" strokeLinecap="round">
        <path d="M-20 140 C160 120 260 220 660 180" /><path d="M-20 420 C200 380 360 470 660 430" />
        <path d="M120 -20 C140 200 90 420 150 760" /><path d="M430 -20 C400 240 480 500 420 760" />
      </g>
      <g stroke="#282722" strokeWidth="3" fill="none">
        <path d="M-20 290H660" /><path d="M-20 560H660" /><path d="M280 -20V760" /><path d="M560 -20V760" /><path d="M0 40 640 680" />
      </g>
      <path d="M60 640 C200 600 220 480 280 430 S420 360 470 260 S560 140 600 90" stroke="#F6D35C" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M90 120 C180 170 230 260 300 300 S380 470 520 560" stroke="#F6D35C" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" fill="none" opacity=".7" />
      <circle cx="280" cy="430" r="40" fill="#F6D35C" opacity=".08" />
      <MapPin x={268} y={398} w={24} color="#F6D35C" />
      <MapPin x={461} y={232} w={18} color="#F4F2EA" />
      <MapPin x={291} y={275} w={18} color="#F4F2EA" />
    </svg>
  );
}

/** Etiqueta do mapa, como anotação num mapa de papel */
function Tag({ dot, children, className = '', style }: { dot: string; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`absolute whitespace-nowrap rounded bg-white text-[#1C1B18] px-2.5 py-1.5 text-[11px] font-medium shadow-[0_6px_20px_rgba(0,0,0,.25)] ${className}`} style={{ fontFamily: MONO, ...style }}>
      <i className="inline-block size-[7px] rounded-full mr-1.5 align-[1px]" style={{ background: dot }} />{children}
    </div>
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

  const fail = (err: unknown) => setError(err instanceof ApiError ? err.message : 'Não foi possível entrar agora.');

  async function submitLogin(e: FormEvent) {
    e.preventDefault();
    // O botão fica sempre amarelo cheio (desativado ele parecia quebrado): a falta de dado vira aviso no campo
    if (!email.trim() || !password) { setInfo(null); setError('Preencha o e-mail e a senha para entrar.'); return; }
    setBusy(true); setError(null); setInfo(null);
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
  const loginError = step === 'login' && !!error;

  return (
    <div className="min-h-full flex flex-col lg:grid lg:grid-cols-[1fr_1.15fr] bg-[#0B0B0A] text-[#F4F2EA]" data-theme="dark">
      {/* Celular: o mapa vira uma faixa no topo que se dissolve no preto */}
      <div className="relative h-[260px] shrink-0 overflow-hidden lg:hidden" aria-hidden="true">
        <FieldMap compact />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,11,10,.35)_0%,rgba(11,11,10,0)_30%,rgba(11,11,10,0)_55%,#0B0B0A_100%)]" />
        <div className="absolute left-6 top-[max(1.5rem,env(safe-area-inset-top))]"><Logo height={26} className="text-white" /></div>
        <Tag dot="#F6D35C" style={{ left: '53%', top: '43%' }} className="text-[10px]">Equipe 03 · em rota</Tag>
      </div>

      {/* Formulário */}
      <section className="relative z-10 flex flex-1 flex-col px-6 pb-8 -mt-7 lg:mt-0 lg:px-16 lg:py-12">
        <div className="hidden lg:block"><Logo height={30} className="text-white" /></div>
        <div className="w-full max-w-[400px] mx-auto lg:mx-0 lg:my-auto">
          <h1 className="text-[28px] lg:text-[34px] leading-[1.15] font-semibold tracking-[-0.01em] text-white">{title}</h1>

          {step === 'login' && (
            <form onSubmit={submitLogin} className="mt-2.5" noValidate>
              <p className="text-[#9D9A90] text-sm lg:text-[15px] mb-6 lg:mb-8 max-w-[340px]">Entre para planejar territórios e acompanhar suas equipes em campo.</p>
              {info && <div className="mb-4"><Notice tone="ok">{info}</Notice></div>}
              <div className="space-y-3.5 lg:space-y-4">
                <Field label="E-mail" icon={<Mail className="size-[18px]" />} invalid={loginError}>
                  <input className={inputCls} type="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="nome@empresa.com.br" value={email} onChange={(e) => setEmail(e.target.value)} required aria-invalid={loginError} />
                </Field>
                <div>
                  <Field label="Senha" icon={<Lock className="size-[18px]" />} invalid={loginError}>
                    <input className={inputCls} type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required aria-invalid={loginError} aria-describedby={loginError ? 'login-erro' : undefined} />
                    <button type="button" onClick={() => setShow((s) => !s)} className="text-[#77746B] hover:text-white" aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>
                      {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                    </button>
                  </Field>
                  {loginError && (
                    <p id="login-erro" role="alert" className="flex items-start gap-1.5 mt-1.5 text-[12.5px] leading-snug text-[#F08B7A]">
                      <AlertCircle className="size-4 shrink-0 mt-px" />{error}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end mt-2 mb-5 lg:mb-6">
                <button type="button" onClick={() => { setStep('forgot'); setError(null); setInfo(null); }} className={linkCls}>Esqueceu a senha?</button>
              </div>
              <Button type="submit" variant="primary" loading={busy} className={primaryCls}>
                Entrar <ArrowRight className="size-[18px]" />
              </Button>
              <p className="mt-5 text-[13px] text-[#9D9A90] text-center lg:text-left">Ainda não tem acesso? Peça ao gestor da sua equipe.</p>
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
        <div className="hidden lg:block text-xs text-[#5F5D57]">RASTRO · Gestão Hummm</div>
      </section>

      {/* Computador: o mapa como palco do produto, num quadro escuro */}
      <section className="relative hidden lg:block m-4 rounded-[10px] overflow-hidden border border-[#2A2925] bg-[#1E1D1A]" aria-hidden="true">
        <FieldMap />
        <Tag dot="#8C887C" style={{ left: '7%', top: '13%' }}>Rota planejada</Tag>
        <Tag dot="#3C8B4A" style={{ left: '62%', top: '27%' }}>Visita concluída</Tag>
        <Tag dot="#F6D35C" style={{ left: '48%', top: '52%' }}>Equipe 03 · em rota</Tag>
        <div className="absolute left-7 right-7 bottom-7">
          <p className="text-[22px] leading-[1.3] font-medium max-w-[440px]">O território que você planejou, comparado com o percurso que a equipe fez de verdade.</p>
          <small className="block mt-2.5 text-[11px] tracking-[.04em] text-[#A8A497]" style={{ fontFamily: MONO }}>MAPA ILUSTRATIVO · PERCURSO × PLANEJAMENTO</small>
        </div>
      </section>
    </div>
  );
}
