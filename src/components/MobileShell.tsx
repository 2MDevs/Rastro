import { lazy, ReactNode, Suspense, useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, LayoutGrid, LogOut, Map as MapIcon, Moon, EllipsisVertical, ShieldCheck, Sun, X } from 'lucide-react';
import { currentTheme, setTheme } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { setStoreView, useStoreView } from '../lib/storeView';
import { Symbol } from '../brand/Logo';
import { Spinner, cx } from './ui';
import type { NavItem } from './AppShell';

const FranchisorMap = lazy(() => import('../pages/FranchisorMap'));

/**
 * Celular da Matriz com cara de aplicativo (no computador continua a área de trabalho com janelas e abas):
 * - Embaixo: atalhos das telas mais usadas + "Mais" com todas as telas.
 * - Em cima: título da tela, voltar (nas telas de detalhe) e o menu ⋮ com conta, tema, avisos e sair.
 * - Cada tela é uma página de verdade: o botão voltar do celular volta para a tela anterior
 *   (antes ele não fazia nada e era preciso fechar abas uma a uma).
 */
const BOTTOM = ['/', '/unidades', '/campanhas', '/relatorios', '/percursos'];

/** Nome da tela pelo endereço (a tela do menu cujo endereço combina) */
function titleFor(path: string, items: NavItem[]) {
  if (path === '/') return 'Mapa da rede';
  if (/^\/unidades\/[^/]+/.test(path)) return 'Painel da loja';
  const it = [...items].sort((a, b) => b.to.length - a.to.length).find((i) => i.to !== '/' && (path === i.to || path.startsWith(i.to + '/')));
  if (!it) return 'RASTRO';
  return it.label;
}
/** Telas de detalhe (ex.: /campanhas/123) têm "voltar"; as do menu, não */
const isDetail = (path: string) => path.split('/').filter(Boolean).length > 1;
const parentOf = (path: string) => '/' + path.split('/').filter(Boolean)[0];

export function MobileShell({ items, admin, account, scope, tray, children }: {
  items: NavItem[]; admin: NavItem[]; account: NavItem; scope: string; tray: ReactNode; children: ReactNode;
}) {
  const loc = useLocation();
  const navigate = useNavigate();
  const view = useStoreView();
  const { user, logout } = useAuth();
  const [sheet, setSheet] = useState<null | 'more' | 'account'>(null);
  const path = loc.pathname;
  useEffect(() => setSheet(null), [loc.pathname, loc.search]);
  // Visão da loja só enquanto está no painel de uma loja (igual ao computador)
  useEffect(() => { if (view && !path.startsWith('/unidades/')) setStoreView(null); }, [path, view?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Botão voltar do celular fecha a folha aberta antes de sair da tela
  useEffect(() => {
    if (!sheet) return;
    history.pushState({ ...(history.state ?? {}), rsSheet: true }, '');
    const onPop = () => setSheet(null);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.rsSheet) history.back();
    };
  }, [sheet]);

  const all = [...items, ...admin, account];
  const tabs = BOTTOM.map((p) => (p === '/' ? { to: '/', label: 'Início', icon: <MapIcon className="size-[18px]" /> } as NavItem : items.find((i) => i.to === p)))
    .filter(Boolean).slice(0, 4) as NavItem[];
  const inTabs = (to: string) => tabs.some((t) => t.to === to);
  const back = () => {
    // Veio de outra tela do RASTRO: volta para ela; abriu direto pelo link: sobe para a lista
    if ((history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate(parentOf(path));
  };
  const onMap = path === '/';
  const detail = isDetail(path);

  return (
    <div className="h-full flex flex-col bg-bg">
      {/* Barra de cima: voltar · título · avisos · menu da conta */}
      <header className="pt-safe shrink-0 border-b border-line bg-panel no-print">
        <div className="h-14 flex items-center gap-1 px-2">
          {detail ? (
            <button type="button" onClick={back} aria-label="Voltar" className="rs-tap-icon size-11 rounded-xl flex items-center justify-center text-ink hover:bg-panel-2">
              <ArrowLeft className="size-5" />
            </button>
          ) : (
            <span className="size-11 flex items-center justify-center"><Symbol size={26} /></span>
          )}
          <div className="flex-1 min-w-0 px-1">
            <h1 className="text-[15px] font-semibold text-ink truncate leading-tight">{titleFor(path, all)}</h1>
            <div className="text-[11px] text-ink-3 truncate leading-tight">{view ? `Visão da loja · ${view.name}` : scope}</div>
          </div>
          <div className="flex items-center">{tray}</div>
          <button type="button" onClick={() => setSheet('account')} aria-label="Conta e configurações" title="Conta e configurações"
            className="rs-tap-icon size-11 rounded-xl flex items-center justify-center text-ink-2 hover:bg-panel-2">
            <EllipsisVertical className="size-5" />
          </button>
        </div>
      </header>

      {/* Tela */}
      <main className={cx('relative flex-1 min-h-0', onMap || path === '/mapa' ? 'overflow-hidden' : 'overflow-y-auto scroll-thin')}>
        {onMap ? <Suspense fallback={<Spinner />}><div className="absolute inset-0 rs-mobile-map"><FranchisorMap /></div></Suspense>
          : path === '/mapa' ? children
          : <div className="p-3 pb-8">{children}</div>}
      </main>

      {/* Atalhos de baixo */}
      <nav className="shrink-0 border-t border-line bg-panel pb-safe no-print" aria-label="Atalhos">
        <div className="flex">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} replace={path !== '/' && !detail}
              className={({ isActive }) => cx('flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-medium',
                (isActive || (t.to !== '/' && path.startsWith(t.to + '/'))) && sheet !== 'more' ? 'text-accent-ink' : 'text-ink-3')}>
              {({ isActive }) => {
                const on = (isActive || (t.to !== '/' && path.startsWith(t.to + '/'))) && sheet !== 'more';
                return (<>
                  <span className={cx('flex items-center justify-center h-8 w-14 rounded-full transition-colors', on && 'bg-amarelo text-grafite')}>{t.icon}</span>
                  <span className="truncate max-w-full text-[10.5px] tracking-tight">{t.short ?? t.label}</span>
                </>);
              }}
            </NavLink>
          ))}
          <button type="button" onClick={() => setSheet(sheet === 'more' ? null : 'more')} aria-expanded={sheet === 'more'}
            className={cx('flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-medium', sheet === 'more' ? 'text-accent-ink' : 'text-ink-3')}>
            <span className={cx('flex items-center justify-center h-8 w-14 rounded-full transition-colors', sheet === 'more' && 'bg-amarelo text-grafite')}><LayoutGrid className="size-[18px]" /></span>
            <span>Mais</span>
          </button>
        </div>
      </nav>

      {/* Folhas que sobem de baixo: "Mais" (todas as telas) e ⋮ (conta e configurações) */}
      {sheet && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSheet(null)} />
          <div role="dialog" aria-label={sheet === 'more' ? 'Todas as telas' : 'Conta e configurações'}
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] rounded-t-3xl bg-panel border-t border-line shadow-2xl flex flex-col pb-safe rs-sheet-in">
            <div className="relative flex items-center justify-between px-5 pt-4 pb-2">
              <span className="absolute left-1/2 -translate-x-1/2 top-2 h-1 w-10 rounded-full bg-line" aria-hidden />
              <span className="text-sm font-semibold text-ink">{sheet === 'more' ? 'Todas as telas' : 'Conta'}</span>
              <button type="button" onClick={() => setSheet(null)} aria-label="Fechar" className="rs-tap-icon size-10 rounded-xl flex items-center justify-center text-ink-2 hover:bg-panel-2"><X className="size-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto scroll-thin px-3 pb-4">
              {sheet === 'more' ? (<>
                <Grid items={items.filter((i) => i.to !== '/' && !inTabs(i.to))} />
                {admin.length > 0 && (<>
                  <div className="px-2 pt-4 pb-2 text-[11px] uppercase tracking-wide text-ink-3">Administração</div>
                  <Grid items={admin} />
                </>)}
              </>) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-3 rounded-2xl border border-line bg-panel-2 p-3">
                    <div className="size-11 shrink-0 rounded-full bg-amarelo text-grafite flex items-center justify-center font-bold">{(user?.name ?? '?').slice(0, 1)}</div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">{user?.name}</div>
                      <div className="text-xs text-ink-3 truncate">{user?.roleLabel} · {scope}</div>
                    </div>
                  </div>
                  <Row icon={<ShieldCheck className="size-5" />} label="Segurança da conta" hint="Senha, PIN e aparelhos conectados" onClick={() => navigate(account.to, { replace: true })} />
                  <ThemeRow />
                  {view && <Row icon={<ArrowLeft className="size-5" />} label="Voltar ao Painel Matriz" hint={`Sair da visão da loja ${view.name}`} onClick={() => { setStoreView(null); navigate('/', { replace: true }); }} />}
                  <Row icon={<LogOut className="size-5" />} label="Sair" danger onClick={logout} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Grid({ items }: { items: NavItem[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} replace
          className={({ isActive }) => cx('flex flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3 min-h-[88px] text-center text-[12px] leading-tight',
            isActive ? 'bg-amarelo text-grafite border-amarelo font-semibold' : 'border-line bg-panel-2 text-ink-2 active:bg-panel')}>
          <span className="[&>svg]:size-6">{i.icon}</span><span>{i.label}</span>
        </NavLink>
      ))}
    </div>
  );
}

function Row({ icon, label, hint, onClick, danger }: { icon: ReactNode; label: string; hint?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={cx('w-full min-h-14 flex items-center gap-3 rounded-2xl px-3 text-left hover:bg-panel-2 active:bg-panel-2', danger ? 'text-danger' : 'text-ink')}>
      <span className={cx('size-10 shrink-0 rounded-xl flex items-center justify-center', danger ? 'bg-danger/10' : 'bg-panel-2')}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-ink-3 truncate">{hint}</span>}
      </span>
    </button>
  );
}

function ThemeRow() {
  const [t, setT] = useState(currentTheme());
  const dark = t === 'dark';
  return <Row icon={dark ? <Sun className="size-5" /> : <Moon className="size-5" />} label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
    hint="Aparência do RASTRO neste aparelho" onClick={() => { const n = dark ? 'light' : 'dark'; setTheme(n); setT(n); }} />;
}
