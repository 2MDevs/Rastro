import { lazy, PointerEvent as RPointerEvent, ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { LayoutGrid, LogOut, Maximize2, Minimize2, Minus, PictureInPicture2, Plus, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { setStoreView, useStoreView } from '../lib/storeView';
import { Symbol } from '../brand/Logo';
import { cx } from './ui';
import type { NavItem } from './AppShell';

const FranchisorMap = lazy(() => import('../pages/FranchisorMap'));

/**
 * Painel da Matriz como "área de trabalho": o mapa da rede fica sempre ao fundo, sem cabeçalho.
 * As telas do sistema abrem numa janela no estilo Windows (mover, redimensionar, minimizar, maximizar e fechar),
 * cada uma numa aba como no navegador. Uma aba nova mostra os atalhos do menu.
 */
interface Tab { id: number; path: string | null }
interface Rect { x: number; y: number; w: number; h: number }
interface DeskState { tabs: Tab[]; active: number; open: boolean; max: boolean; rect: Rect }

const KEY = 'rastro-janela';
const DOCK_H = 76; // espaço da barra de baixo
let seq = Date.now();

function defaultRect(): Rect {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.min(1180, W - 96), h = Math.min(780, H - DOCK_H - 64);
  return { x: Math.max(16, (W - w) / 2), y: Math.max(16, (H - DOCK_H - h) / 2), w, h };
}
/**
 * A posição e o tamanho da janela ficam guardados na aba do navegador. Se a tela mudou de tamanho
 * (girou o celular, saiu da tela cheia, abriu em outro monitor), a janela guardada podia ficar minúscula
 * ou maior que a tela: aqui ela volta para o tamanho padrão ou é encaixada dentro da tela.
 */
function fitRect(r: Rect | undefined): Rect {
  const W = window.innerWidth, H = window.innerHeight;
  const d = defaultRect();
  if (!r || !Number.isFinite(r.w) || !Number.isFinite(r.h)) return d;
  if (r.w < Math.min(480, d.w * 0.55) || r.h < Math.min(360, d.h * 0.55) || r.w > W || r.h > H - DOCK_H + 16) return d;
  return { ...r, x: Math.min(Math.max(8, r.x), W - r.w - 8), y: Math.min(Math.max(8, r.y), Math.max(8, H - DOCK_H - r.h)) };
}
function load(): DeskState {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.tabs)) return { ...s, open: false, rect: fitRect(s.rect) };
  } catch { /* ok */ }
  return { tabs: [], active: 0, open: false, max: false, rect: defaultRect() };
}

/** Título da aba: a tela do menu cujo endereço combina com o da aba */
function tabInfo(path: string | null, items: NavItem[]) {
  if (!path) return { label: 'Nova aba', icon: <LayoutGrid className="size-[18px]" /> };
  const p = path.split('?')[0];
  const it = [...items].sort((a, b) => b.to.length - a.to.length).find((i) => i.to !== '/' && (p === i.to || p.startsWith(i.to + '/')));
  if (p.startsWith('/unidades/')) return { label: 'Painel da loja', icon: it?.icon };
  return { label: it ? (p === it.to ? it.label : `${it.label} · detalhe`) : 'Tela', icon: it?.icon };
}

export function Desk({ items, admin, account, scope, tray, children }: {
  items: NavItem[]; admin: NavItem[]; account: NavItem; scope: string; tray: ReactNode; children: ReactNode;
}) {
  const loc = useLocation();
  const navigate = useNavigate();
  const view = useStoreView();
  const [st, setSt] = useState<DeskState>(load);
  // Tela mudou de tamanho: encaixa a janela de novo (e o modo celular, que usa a tela inteira, é recalculado)
  const [, setViewport] = useState(0);
  useEffect(() => {
    let t: number | undefined;
    const onResize = () => {
      clearTimeout(t);
      t = window.setTimeout(() => { setSt((s) => ({ ...s, rect: fitRect(s.rect) })); setViewport((n) => n + 1); }, 150);
    };
    window.addEventListener('resize', onResize);
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize); };
  }, []);
  const all = [...items, ...admin, account];
  const path = loc.pathname + loc.search;
  const small = typeof window !== 'undefined' && window.innerWidth < 768;
  // Janela fora do navegador (Chrome, Edge e Opera no computador): arrastar até a borda e soltar
  const pipSupported = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
  const [pip, setPip] = useState<Window | null>(null);
  const [edge, setEdge] = useState(false);
  const popOut = async () => {
    if (!pipSupported || pip) return;
    try {
      const w: Window = await (window as any).documentPictureInPicture.requestWindow({ width: Math.round(st.rect.w), height: Math.round(st.rect.h) });
      // Mesmo visual da plataforma: copia os estilos, a fonte e o tema
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const style = w.document.createElement('style');
          style.textContent = Array.from(sheet.cssRules).map((r) => r.cssText).join('\n');
          w.document.head.appendChild(style);
        } catch {
          if (sheet.href) { const link = w.document.createElement('link'); link.rel = 'stylesheet'; link.href = sheet.href; w.document.head.appendChild(link); }
        }
      }
      w.document.documentElement.dataset.theme = document.documentElement.dataset.theme ?? '';
      w.document.title = 'RASTRO';
      w.document.body.style.margin = '0';
      w.document.body.style.height = '100vh';
      w.addEventListener('pagehide', () => setPip(null));
      setPip(w);
      setSt((s) => ({ ...s, open: true }));
    } catch { /* navegador recusou (ex.: sem o gesto do usuário): a janela fica na página */ }
  };
  // Tema trocado: a janela destacada acompanha. Janela fechada pelo menu: a destacada fecha junto.
  useEffect(() => {
    if (!pip) return;
    const onTheme = (e: any) => { pip.document.documentElement.dataset.theme = e.detail; };
    window.addEventListener('rastro-tema', onTheme);
    return () => window.removeEventListener('rastro-tema', onTheme);
  }, [pip]);
  useEffect(() => { if (pip && !st.open) pip.close(); }, [pip, st.open]);
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch { /* ok */ } }, [st]);

  // Endereço mudou (menu, link dentro da tela ou clique numa loja do mapa): abre/atualiza a aba
  useEffect(() => {
    if (loc.pathname === '/') return;
    setSt((s) => {
      const cur = s.tabs.find((t) => t.id === s.active);
      if (cur && cur.path === path && s.open) return s;
      // Janela aberta: navega dentro da aba ativa (como no navegador). Fechada ou minimizada: abre aba nova.
      if (s.open && cur) return { ...s, tabs: s.tabs.map((t) => (t.id === cur.id ? { ...t, path } : t)) };
      const same = s.tabs.find((t) => t.path === path);
      if (same) return { ...s, active: same.id, open: true };
      const t = { id: ++seq, path };
      return { ...s, tabs: [...s.tabs, t], active: t.id, open: true };
    });
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Visão da loja só enquanto a aba ativa é o painel de uma loja
  useEffect(() => {
    if (view && !loc.pathname.startsWith('/unidades/')) setStoreView(null);
  }, [loc.pathname, view?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = st.tabs.find((t) => t.id === st.active) ?? null;
  const go = (p: string | null) => navigate(p ?? '/');
  const activate = (t: Tab) => { setSt((s) => ({ ...s, active: t.id, open: true })); go(t.path); };
  const newTab = () => { const t = { id: ++seq, path: null }; setSt((s) => ({ ...s, tabs: [...s.tabs, t], active: t.id, open: true })); go(null); };
  const closeTab = (id: number) => {
    const rest = st.tabs.filter((t) => t.id !== id);
    if (!rest.length) { close(); return; }
    if (id === st.active) { const i = st.tabs.findIndex((t) => t.id === id); const next = rest[Math.max(0, i - 1)]; setSt((s) => ({ ...s, tabs: rest, active: next.id })); go(next.path); }
    else setSt((s) => ({ ...s, tabs: rest }));
  };
  // Maximizar = tela cheia do navegador (como o F11); restaurar, minimizar ou fechar saem dela
  const exitFull = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  const minimize = () => { exitFull(); setSt((s) => ({ ...s, open: false })); go(null); };
  const close = () => { exitFull(); setSt((s) => ({ ...s, tabs: [], open: false })); go(null); };
  const toggleMax = () => {
    const next = !st.max;
    setSt((s) => ({ ...s, max: next }));
    if (next) document.documentElement.requestFullscreen?.().catch(() => { /* navegador recusou: só maximiza na página */ });
    else exitFull();
  };
  // Saiu da tela cheia pelo Esc/F11: a janela volta ao tamanho de antes
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setSt((s) => (s.max ? { ...s, max: false } : s)); };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const startClick = () => {
    if (pip) { pip.close(); return; } // janela destacada: o menu traz ela de volta
    if (st.open) { minimize(); return; }
    if (active) activate(active); else newTab();
  };
  const openItem = (to: string) => {
    if (to === '/app') { navigate('/app'); return; }
    setSt((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, path: to } : t)), open: true }));
    navigate(to);
  };

  // Mover e redimensionar com o ponteiro
  const drag = useRef<{ mode: string; sx: number; sy: number; r: Rect } | null>(null);
  const startDrag = (mode: string) => (e: RPointerEvent) => {
    if (st.max || small || e.button !== 0) return;
    if (mode === 'move' && (e.target as HTMLElement).closest('button,a')) return;
    e.preventDefault();
    drag.current = { mode, sx: e.clientX, sy: e.clientY, r: st.rect };
    // Captura o ponteiro: o arraste continua mesmo quando passa da borda do navegador
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ok */ }
    const atEdge = (ev: PointerEvent) => ev.clientX <= 2 || ev.clientY <= 2 || ev.clientX >= window.innerWidth - 3 || ev.clientY >= window.innerHeight - 3;
    const onMove = (ev: PointerEvent) => {
      const d = drag.current; if (!d) return;
      const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
      let { x, y, w, h } = d.r;
      if (d.mode === 'move') { x += dx; y = Math.max(0, y + dy); if (pipSupported) setEdge(atEdge(ev)); }
      else {
        if (d.mode.includes('e')) w = Math.max(420, w + dx);
        if (d.mode.includes('s')) h = Math.max(300, h + dy);
        if (d.mode.includes('w')) { const nw = Math.max(420, w - dx); x += w - nw; w = nw; }
        if (d.mode.includes('n')) { const nh = Math.max(300, h - dy); y = Math.max(0, y + h - nh); h = nh; }
      }
      setSt((s) => ({ ...s, rect: { x, y, w, h } }));
    };
    const onUp = (ev: PointerEvent) => {
      // Soltou na borda do navegador: a janela sai para fora (se o navegador suportar)
      if (drag.current?.mode === 'move' && pipSupported && atEdge(ev)) { const back = drag.current.r; setSt((s) => ({ ...s, rect: back })); popOut(); }
      setEdge(false);
      drag.current = null; window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); document.body.style.userSelect = ''; };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const max = st.max || small;
  const frame = max ? { left: 0, top: 0, width: '100%', height: '100%' } : { left: st.rect.x, top: st.rect.y, width: st.rect.w, height: st.rect.h };
  const fullBleed = active?.path?.startsWith('/mapa');

  const windowBody = (popped: boolean) => (
    <>
          {/* Barra de título com abas */}
          <div className="flex items-end gap-1 bg-panel-2 pl-2 pt-2 select-none" onPointerDown={popped ? undefined : startDrag('move')} onDoubleClick={(e) => { if (!popped && !(e.target as HTMLElement).closest('button')) toggleMax(); }}>
            <div className="flex-1 min-w-0 flex items-end gap-1 overflow-x-auto no-scrollbar">
              {st.tabs.map((t) => {
                const info = tabInfo(t.path, all);
                const on = t.id === st.active;
                return (
                  <div key={t.id} onClick={() => activate(t)}
                    className={cx('group/tab relative flex items-center gap-2 h-9 min-w-0 w-48 shrink-0 rounded-t-lg pl-3 pr-1.5 text-[13px] cursor-default',
                      on ? 'bg-panel text-ink' : 'text-ink-3 hover:bg-panel/60 hover:text-ink')}>
                    <span className="shrink-0 [&>svg]:size-4">{info.icon}</span>
                    <span className="truncate flex-1">{info.label}</span>
                    <button type="button" aria-label="Fechar aba" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}
                      className="rs-tap-icon shrink-0 size-6 rounded-md flex items-center justify-center hover:bg-panel-2"><X className="size-3.5" /></button>
                  </div>
                );
              })}
              <button type="button" aria-label="Nova aba" onClick={newTab} className="rs-tap-icon mb-1 shrink-0 size-7 rounded-md flex items-center justify-center text-ink-2 hover:bg-panel"><Plus className="size-4" /></button>
            </div>
            <div className="flex self-start -mt-2 shrink-0">
              {/* Janela destacada: o próprio navegador já tem o botão de voltar para a aba */}
              {popped ? null : (<>
                <button type="button" aria-label="Minimizar" onClick={minimize} className="h-10 w-11 flex items-center justify-center text-ink-2 hover:bg-panel"><Minus className="size-4" /></button>
                {!small && <button type="button" aria-label={st.max ? 'Restaurar' : 'Maximizar'} onClick={toggleMax} className="h-10 w-11 flex items-center justify-center text-ink-2 hover:bg-panel">{st.max ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}</button>}
                <button type="button" aria-label="Fechar janela" onClick={close} className="h-10 w-12 flex items-center justify-center text-ink-2 hover:bg-[#E81123] hover:text-white"><X className="size-4" /></button>
              </>)}
            </div>
          </div>
          {/* Conteúdo da tela */}
          <div className={cx('relative flex-1 min-h-0 bg-bg', fullBleed ? 'overflow-hidden' : 'overflow-y-auto scroll-thin')}>
            {active?.path ? (fullBleed ? children : <div className={cx('max-w-7xl mx-auto p-3 sm:p-6', max && !popped ? 'pb-28' : 'pb-10')}>{children}</div>)
              : <Launcher items={items} admin={admin} account={account} scope={scope} onOpen={openItem} />}
          </div>
    </>
  );

  return (
    <div className="relative h-full overflow-hidden rs-immersive">
      <Suspense fallback={null}><FranchisorMap /></Suspense>

      {/* Logo: só o símbolo; o nome abre para o lado ao passar o mouse */}
      <div className="group absolute left-3 top-[calc(0.75rem+env(safe-area-inset-top))] max-sm:top-[calc(4.25rem+env(safe-area-inset-top))] z-20 flex items-center h-11 rounded-full border border-line bg-panel/80 backdrop-blur-md shadow-lg pl-2.5 pr-2.5 hover:pr-4 transition-all">
        <Symbol size={24} />
        <span className="max-w-0 overflow-hidden whitespace-nowrap font-bold tracking-[0.18em] text-sm text-ink transition-all duration-300 group-hover:max-w-40 group-hover:ml-2.5">
          RASTRO <span className="font-normal tracking-normal text-ink-3 text-xs">· {scope}</span>
        </span>
      </div>

      {/* Conexão, avisos e tema */}
      <div className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] max-sm:top-[calc(4.25rem+env(safe-area-inset-top))] z-20 flex items-center gap-1 rounded-full border border-line bg-panel/80 backdrop-blur-md shadow-lg px-1.5 h-11">{tray}</div>

      {st.open && !pip && (
        <div role="dialog" aria-label="Janela" style={frame}
          className={cx('absolute z-30 flex flex-col overflow-hidden border border-line bg-panel shadow-2xl rs-start-in', max ? 'rounded-none' : 'rounded-xl')}>
          {windowBody(false)}
          {edge && <div className="absolute inset-0 z-20 flex items-center justify-center bg-amarelo/85 text-grafite text-sm font-semibold pointer-events-none"><PictureInPicture2 className="size-5 mr-2" />Solte para tirar a janela do navegador</div>}
          {!max && ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((m) => (
            <div key={m} onPointerDown={startDrag(m)} className={cx('absolute z-10', RESIZE[m])} />
          ))}
        </div>
      )}
      {/* Janela destacada: fora do navegador, na frente de tudo (Picture-in-Picture de documento) */}
      {pip && createPortal(<div className="h-full flex flex-col bg-panel text-ink">{windowBody(true)}</div>, pip.document.body)}

      {/* Barra de baixo: botão de menu + janela minimizada */}
      <div className="absolute left-1/2 -translate-x-1/2 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-1.5 rounded-2xl border border-line bg-panel/80 backdrop-blur-md shadow-xl p-1.5">
        <button type="button" onClick={startClick} aria-label="Menu" aria-expanded={st.open} title="Menu"
          className={cx('size-11 rounded-xl flex items-center justify-center transition-colors', st.open ? 'bg-amarelo text-grafite' : 'text-ink hover:bg-panel-2')}>
          <LayoutGrid className="size-5" />
        </button>
        {st.tabs.length > 0 && !st.open && (
          <button type="button" onClick={() => active && activate(active)} className="h-11 max-w-44 rounded-xl px-3 flex items-center gap-2 text-sm text-ink-2 hover:bg-panel-2 border-b-2 border-amarelo">
            <span className="shrink-0 [&>svg]:size-4">{tabInfo(active?.path ?? null, all).icon}</span>
            <span className="truncate">{st.tabs.length > 1 ? `${st.tabs.length} abas` : tabInfo(active?.path ?? null, all).label}</span>
          </button>
        )}
      </div>
    </div>
  );
}

const RESIZE: Record<string, string> = {
  n: 'top-0 left-2 right-2 h-1.5 cursor-ns-resize', s: 'bottom-0 left-2 right-2 h-1.5 cursor-ns-resize',
  e: 'right-0 top-2 bottom-2 w-1.5 cursor-ew-resize', w: 'left-0 top-2 bottom-2 w-1.5 cursor-ew-resize',
  ne: 'top-0 right-0 size-3 cursor-nesw-resize', sw: 'bottom-0 left-0 size-3 cursor-nesw-resize',
  nw: 'top-0 left-0 size-3 cursor-nwse-resize', se: 'bottom-0 right-0 size-3 cursor-nwse-resize',
};

/** Aba nova: atalhos do menu, como a página inicial do navegador */
function Launcher({ items, admin, account, scope, onOpen }: { items: NavItem[]; admin: NavItem[]; account: NavItem; scope: string; onOpen: (to: string) => void }) {
  const { user, logout } = useAuth();
  const tile = (i: NavItem) => (
    <button key={i.to} type="button" onClick={() => onOpen(i.to)}
      className="flex flex-col items-center justify-center gap-2 rounded-xl px-2 py-3 text-center text-[12.5px] leading-tight min-h-[92px] text-ink-2 hover:bg-panel-2 hover:text-ink border border-transparent hover:border-line">
      <span className="[&>svg]:size-6">{i.icon}</span><span>{i.label}</span>
    </button>
  );
  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6">
      <section>
        <div className="px-1 pb-2 text-[11px] uppercase tracking-wide text-ink-3">Telas</div>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">{items.filter((i) => i.to !== '/').map(tile)}</div>
      </section>
      {admin.length > 0 && (
        <section>
          <div className="px-1 pb-2 text-[11px] uppercase tracking-wide text-ink-3">Administração</div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">{admin.map(tile)}</div>
        </section>
      )}
      <div className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 px-4 py-3">
        <div className="size-9 shrink-0 rounded-full bg-amarelo text-grafite flex items-center justify-center text-sm font-bold">{(user?.name ?? '?').slice(0, 1)}</div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium text-ink truncate">{user?.name}</div>
          <div className="text-xs text-ink-3 truncate">{user?.roleLabel} · {scope}</div>
        </div>
        <button type="button" onClick={() => onOpen(account.to)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-9 text-xs text-ink-2 hover:bg-panel hover:text-ink"><ShieldCheck className="size-4" /><span className="hidden sm:inline">Conta</span></button>
        <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-9 text-xs text-ink-2 hover:bg-panel hover:text-danger"><LogOut className="size-4" />Sair</button>
      </div>
    </div>
  );
}
