import { ReactNode, useEffect, useRef, useState } from 'react';
import { Store as StoreIcon, Route as RouteIcon, Megaphone, Radio, Target, Flag, Footprints, Settings, Check, ListFilter } from 'lucide-react';
import { distance, num, pct } from '../lib/format';
import { cx } from './ui';

/**
 * Barra de indicadores da Matriz: faixa preta pequena "pendurada" no topo do mapa, com anéis de progresso.
 * Quais indicadores aparecem e o período são escolhidos no botão de configuração, que fica invisível
 * e só aparece (com um efeito de carregamento) ao passar o mouse no lugar dele.
 */
export type MetricKey = 'stores' | 'km' | 'leaflets' | 'live' | 'coverage' | 'campaigns' | 'sessions';
export interface BarConfig { metrics: MetricKey[]; days: number }

const KEY = 'rastro-matriz-barra';
// Panfletos entregues ainda não são registrados: fora do padrão para não mostrar um "—" sem explicação
export const DEFAULT_BAR: BarConfig = { metrics: ['stores', 'km', 'live'], days: 30 };
export function loadBarConfig(): BarConfig {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && Array.isArray(v.metrics) && v.days) return v; } catch { /* ok */ }
  return DEFAULT_BAR;
}
function saveBarConfig(c: BarConfig) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ok */ } }

export const METRICS: { key: MetricKey; label: string }[] = [
  { key: 'stores', label: 'Lojas' },
  { key: 'km', label: 'Percorrido' },
  { key: 'leaflets', label: 'Panfletos entregues (em breve)' },
  { key: 'live', label: 'Em campo agora' },
  { key: 'coverage', label: 'Cobertura' },
  { key: 'campaigns', label: 'Campanhas ativas' },
  { key: 'sessions', label: 'Percursos' },
];
const PERIODS = [{ days: 1, label: 'Hoje' }, { days: 7, label: '7 dias' }, { days: 30, label: '30 dias' }, { days: 90, label: '90 dias' }];

interface Data { totals: any; stores: number; live: number; leaflets: number | null }

function metric(k: MetricKey, d: Data): { icon: ReactNode; value: string; ring: number | null; color: string; hint: string } {
  const t = d.totals;
  switch (k) {
    case 'stores': return { icon: <StoreIcon />, value: num(d.stores), ring: t && t.stores ? (t.storesOperating / t.stores) * 100 : null, color: '#F97316', hint: t ? `${num(t.storesOperating)} de ${num(t.stores)} em operação` : 'Lojas da rede' };
    case 'km': return { icon: <RouteIcon />, value: t ? distance(t.distanceM) : '—', ring: t?.coverage?.percent ?? null, color: '#4CC38A', hint: t?.coverage?.percent != null ? `Cobertura de ${pct(t.coverage.percent)} das ruas anunciadas` : 'Distância percorrida pelos divulgadores' };
    case 'leaflets': return { icon: <Megaphone />, value: d.leaflets == null ? '—' : num(d.leaflets), ring: null, color: '#F6D35C', hint: d.leaflets == null ? 'Panfletos entregues ainda não são registrados no sistema' : 'Panfletos entregues' };
    case 'live': return { icon: <Radio />, value: num(d.live), ring: d.live ? 100 : 0, color: '#2563EB', hint: 'Divulgadores em campo agora' };
    case 'coverage': return { icon: <Target />, value: t?.coverage?.percent == null ? '—' : pct(t.coverage.percent), ring: t?.coverage?.percent ?? null, color: '#4CC38A', hint: 'Ruas anunciadas por onde o GPS passou' };
    case 'campaigns': {
      const c = t?.campaignsByStatus; const all = c ? c.ACTIVE + c.PLANNED + c.PAUSED : 0;
      return { icon: <Flag />, value: c ? num(c.ACTIVE) : '—', ring: all ? (c.ACTIVE / all) * 100 : null, color: '#B48CF2', hint: c ? `${num(c.PLANNED)} planejadas · ${num(c.PAUSED)} pausadas` : 'Campanhas ativas' };
    }
    case 'sessions': return { icon: <Footprints />, value: t ? num(t.sessions) : '—', ring: null, color: '#F2A541', hint: 'Percursos no período' };
  }
}

function Ring({ value, color, children }: { value: number | null; color: string; children: ReactNode }) {
  const r = 13, c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <span className="relative size-8 shrink-0 flex items-center justify-center text-white [&>svg:last-child]:size-3.5">
      <svg viewBox="0 0 32 32" className="absolute inset-0 -rotate-90">
        <circle cx="16" cy="16" r={r} fill="none" stroke="#3A3A38" strokeWidth="3" />
        <circle cx="16" cy="16" r={r} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ transition: 'stroke-dashoffset .8s ease' }} />
      </svg>
      {children}
    </span>
  );
}

export function NetworkBar({ config, onConfig, data, onFilter, filterActive }: { config: BarConfig; onConfig: (c: BarConfig) => void; data: Data; onFilter?: () => void; filterActive?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [open]);
  const set = (c: BarConfig) => { saveBarConfig(c); onConfig(c); };
  const toggle = (k: MetricKey) => {
    const on = config.metrics.includes(k);
    if (on && config.metrics.length === 1) return; // pelo menos um indicador
    set({ ...config, metrics: on ? config.metrics.filter((m) => m !== k) : METRICS.map((m) => m.key).filter((m) => m === k || config.metrics.includes(m)) });
  };

  return (
    <div ref={box} className="absolute left-1/2 -translate-x-1/2 top-0 z-20 flex flex-col items-center">
      <div className="relative">
      <div className="relative flex items-center gap-3 sm:gap-4 rounded-b-[22px] bg-[#0B0B0A] text-white px-4 sm:px-5 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 shadow-xl">
        {/* cantos côncavos: a barra "escorre" da borda de cima, como na referência */}
        <span aria-hidden className="absolute top-0 -left-4 size-4" style={{ background: 'radial-gradient(circle at 0 100%, transparent 15.5px, #0B0B0A 16px)' }} />
        <span aria-hidden className="absolute top-0 -right-4 size-4" style={{ background: 'radial-gradient(circle at 100% 100%, transparent 15.5px, #0B0B0A 16px)' }} />
        {config.metrics.map((k) => {
          const m = metric(k, data);
          return (
            <div key={k} className="flex items-center gap-2" title={m.hint} aria-label={`${METRICS.find((x) => x.key === k)!.label}: ${m.value}. ${m.hint}`}>
              <Ring value={m.ring} color={m.color}>{m.icon}</Ring>
              <div className="leading-tight">
                <div className="text-[13px] font-semibold tabular whitespace-nowrap">{m.value}</div>
                {/* no celular o nome também aparece (antes era só o número, sem dizer o que era) */}
                <div className="text-[9px] sm:text-[10px] text-white/55 whitespace-nowrap">{METRICS.find((x) => x.key === k)!.label.replace(' (em breve)', '')}</div>
              </div>
            </div>
          );
        })}
      </div>
        {/* Filtragem do mapa: botão separado, à esquerda da barra; invisível até o mouse passar (fica visível com filtro ativo) */}
        {onFilter && (
          <button type="button" onClick={onFilter} aria-label="Filtragem do mapa" title="Filtragem do mapa"
            className={cx('rs-gear absolute right-full top-[calc(0.5rem+env(safe-area-inset-top))] mr-5 h-10 rounded-full bg-[#0B0B0A] text-white shadow-xl flex items-center gap-2 pl-3 pr-4 text-sm font-medium whitespace-nowrap', filterActive && 'is-open')}>
            <ListFilter className="size-[18px]" /><span className="hidden sm:inline">Filtragem</span>
            {filterActive && <span className="size-2 rounded-full bg-amarelo" />}
          </button>
        )}
        {/* Configuração: botão separado, ao lado da barra; invisível até o mouse passar no lugar dele */}
        <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Configurar indicadores e filtros" title="Configurar indicadores e filtros"
          className={cx('rs-gear absolute left-full top-[calc(0.5rem+env(safe-area-inset-top))] ml-5 size-10 rounded-full bg-[#0B0B0A] text-white shadow-xl flex items-center justify-center', open && 'is-open')}>
          <Settings className="size-[18px]" />
        </button>
      </div>

      {open && (
        <div className="mt-2 w-72 rounded-2xl border border-white/10 bg-[#0B0B0A]/95 backdrop-blur-md text-white shadow-2xl p-3 rs-start-in">
          <div className="px-1 pb-1.5 text-[11px] uppercase tracking-wide text-white/50">Período</div>
          <div className="grid grid-cols-4 gap-1 mb-3">
            {PERIODS.map((p) => (
              <button key={p.days} type="button" onClick={() => set({ ...config, days: p.days })}
                className={cx('h-8 rounded-lg text-xs', config.days === p.days ? 'bg-amarelo text-grafite font-semibold' : 'bg-white/5 hover:bg-white/10')}>{p.label}</button>
            ))}
          </div>
          <div className="px-1 pb-1.5 text-[11px] uppercase tracking-wide text-white/50">Indicadores na barra</div>
          <ul>
            {METRICS.map((m) => {
              const on = config.metrics.includes(m.key);
              return (
                <li key={m.key}>
                  <button type="button" onClick={() => toggle(m.key)} className="w-full flex items-center gap-2.5 rounded-lg px-2 h-9 text-sm hover:bg-white/5">
                    <span className={cx('size-4 rounded border flex items-center justify-center', on ? 'bg-amarelo border-amarelo text-grafite' : 'border-white/30')}>{on && <Check className="size-3" />}</span>
                    {m.label}
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={() => set(DEFAULT_BAR)} className="mt-2 w-full h-8 rounded-lg text-xs text-white/60 hover:text-white hover:bg-white/5">Voltar ao padrão</button>
        </div>
      )}
    </div>
  );
}
