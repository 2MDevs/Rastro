import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Layers, LocateFixed, Radio, ChevronDown, ChevronUp, MapPin } from 'lucide-react';
import { get, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLoad } from '../lib/useLoad';
import { useRealtime } from '../lib/events';
import { distance, num, pct, relative } from '../lib/format';
import type { Area, LatLng, SessionInfo } from '../lib/types';
import { MapView, MapFeature } from '../components/map/MapView';
import { defaultPeriod, invalidateStores, useStores } from '../components/filters';
import { cx } from '../components/ui';
import { StoreForm } from './Stores';

/**
 * Painel da Matriz (franqueadora) em mapa de tela cheia: ao abrir, todas as lojas da rede aparecem no mapa.
 * Passar o mouse numa loja mostra o resumo dela; clicar abre o painel da loja.
 * Botões flutuantes: cadastrar loja, mostrar as áreas anunciadas de todas as lojas e reenquadrar.
 * Quem está em campo aparece andando no mapa em tempo real.
 */
const AREAS_KEY = 'rastro-matriz-areas';

const floatBtn = 'pointer-events-auto inline-flex items-center gap-2 rounded-xl border border-line bg-panel/80 backdrop-blur-md px-3 h-10 text-sm font-medium text-ink shadow-lg hover:bg-panel-2';
/** Botões do mapa ficam recolhidos (só o ícone) e mostram o nome ao passar o mouse */
const toolBtn = 'group pointer-events-auto inline-flex items-center rounded-xl border border-line bg-panel/80 backdrop-blur-md px-3 h-10 text-sm font-medium text-ink shadow-lg hover:bg-panel-2 transition-all';
function Reveal({ children }: { children: React.ReactNode }) {
  return <span className="max-w-0 overflow-hidden whitespace-nowrap transition-all duration-300 group-hover:max-w-48 group-hover:ml-2 group-focus-visible:max-w-48 group-focus-visible:ml-2">{children}</span>;
}

export default function FranchisorMap() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [period] = useState(defaultPeriod());
  const [showAreas, setShowAreas] = useState(() => { try { return localStorage.getItem(AREAS_KEY) === '1'; } catch { return false; } });
  const [creating, setCreating] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [focus, setFocus] = useState<{ center: LatLng; zoom?: number; key: number } | null>(null);

  const { stores, reload: reloadStores } = useStores();
  const dash = useLoad((s) => get(`/api/reports/dashboard${qs({ from: period.from, to: period.to })}`, s), [period.from, period.to]);
  const live = useLoad((s) => get<SessionInfo[]>(`/api/tracking/live`, s), []);
  const areas = useLoad((s) => (showAreas ? get<Area[]>('/api/territory/areas', s) : Promise.resolve(null)), [showAreas]);
  useRealtime('tracking', () => live.reload(true), []);
  useRealtime('data', (ev) => { dash.reload(true); if (ev?.kind === 'areas' && showAreas) areas.reload(true); }, [showAreas]);

  const d = dash.data as any;
  const byStore = useMemo(() => new Map<string, any>((d?.stores ?? []).map((s: any) => [s.id, s])), [d]);
  const liveByStore = useMemo(() => {
    const m = new Map<string, SessionInfo[]>();
    for (const s of live.data ?? []) m.set(s.storeId, [...(m.get(s.storeId) ?? []), s]);
    return m;
  }, [live.data]);

  const mapStores = useMemo(() => stores.map((s) => ({ id: s.id, name: s.name, code: s.code, location: s.location, live: liveByStore.get(s.id)?.length ?? 0 })), [stores, liveByStore]);
  const liveFeatures: MapFeature[] = useMemo(() => (live.data ?? []).filter((s) => s.lastPosition).map((s) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [s.lastPosition!.lng, s.lastPosition!.lat] },
    properties: { sessionId: s.id, userName: s.userName, accuracyM: s.lastPosition!.accuracyM, stale: s.state === 'NO_COMMUNICATION' },
  })), [live.data]);
  const areaFeatures: MapFeature[] = useMemo(() => (areas.data ?? []).map((a) => ({
    type: 'Feature', geometry: a.geometry, properties: { id: a.id, name: a.name, storeId: a.storeId },
  })), [areas.data]);

  // Folga para as lojas não ficarem embaixo do resumo e dos botões flutuantes
  const fitPadding = useMemo(() => (window.innerWidth < 640 ? { top: 150, right: 40, bottom: 100, left: 40 } : { top: 110, right: 80, bottom: 100, left: 80 }), []);
  const located = stores.filter((s) => s.location).length;
  const missing = stores.length - located;
  const t = d?.totals;
  const toggleAreas = () => setShowAreas((v) => { try { localStorage.setItem(AREAS_KEY, v ? '0' : '1'); } catch { /* ok */ } return !v; });

  const tooltip = (id: string) => {
    const st = stores.find((s) => s.id === id);
    const r = byStore.get(id);
    const inField = liveByStore.get(id)?.length ?? 0;
    return (
      <div className="w-60 text-ink">
        <div className="font-semibold leading-tight">{st?.name}</div>
        <div className="text-[11px] text-ink-3 mb-2">{st?.code}{d ? ` · ${d.period.label}` : ''}</div>
        {r ? (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
            <Info label="Km rodados" value={distance(r.distanceM)} />
            <Info label="Ruas anunciadas" value={r.plannedM ? distance(r.plannedM) : '—'} />
            <Info label="Cobertura" value={r.coveragePercent === null ? 'Sem cálculo' : pct(r.coveragePercent)} />
            <Info label="Percursos" value={num(r.sessions)} />
            <Info label="Campanhas ativas" value={num(r.activeCampaigns)} />
            <Info label="Em campo agora" value={inField ? <span className="text-[#2563EB] font-semibold">{inField}</span> : '0'} />
          </dl>
        ) : <div className="text-xs text-ink-3">Carregando resumo...</div>}
        <div className="mt-2 pt-2 border-t border-line text-[11px] text-ink-3 flex justify-between">
          <span>{r?.lastActivityAt ? `Atividade ${relative(r.lastActivityAt)}` : 'Sem atividade no período'}</span>
          <span className="text-ink-2 font-medium">Clique para abrir</span>
        </div>
      </div>
    );
  };

  return (
    <div className="relative h-full">
      <MapView className="absolute inset-0" stores={mapStores} live={liveFeatures} areas={areaFeatures} liveLabels
        visible={{ areas: showAreas, streets: false, routes: false, pois: false }}
        fitKey={`${fitKey}-${located}`} fitPadding={fitPadding} fitZoomOut={1} navigation={false} focus={focus} storeTooltip={tooltip}
        onSelect={(s) => {
          if (s?.kind === 'store' || s?.kind === 'area') navigate(`/unidades/${s.kind === 'store' ? s.props.id : s.props.storeId}`);
          else if (s?.kind === 'live') navigate(`/percursos/${s.props.sessionId}`);
        }} />

      {/* Resumo da rede */}
      <div className="absolute left-[4.25rem] top-[calc(0.75rem+env(safe-area-inset-top))] right-3 sm:right-auto z-10 pointer-events-none">
        <div className="pointer-events-auto inline-flex flex-col rounded-2xl border border-line bg-panel/80 backdrop-blur-md shadow-lg px-4 py-2.5 max-w-full">
          <div className="text-[11px] uppercase tracking-wide text-ink-3">Painel Matriz{d ? ` · ${d.period.label}` : ''}</div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1">
            <Kpi label="Lojas" value={num(stores.length)} />
            <Kpi label="Em campo agora" value={num(live.data?.length ?? 0)} accent={!!live.data?.length} />
            <Kpi label="Km rodados" value={t ? distance(t.distanceM) : '—'} />
            <Kpi label="Cobertura" value={t ? (t.coverage.percent === null ? '—' : pct(t.coverage.percent)) : '—'} />
          </div>
          {missing > 0 && (
            <Link to="/unidades" className="mt-2 inline-flex items-center gap-1 text-xs text-warn hover:underline">
              <MapPin className="size-3.5" /> {missing} loja(s) sem localização no mapa
            </Link>
          )}
        </div>
      </div>

      {/* Botões do mapa (abaixo do zoom) */}
      <div className="absolute right-3 top-[calc(4.5rem+env(safe-area-inset-top))] max-sm:top-[calc(9rem+env(safe-area-inset-top))] z-10 flex flex-col items-end gap-2 pointer-events-none">
        <button type="button" onClick={toggleAreas} aria-pressed={showAreas}
          className={cx(toolBtn, showAreas && 'bg-amarelo text-grafite border-amarelo hover:bg-amarelo')} title="Áreas anunciadas">
          <Layers className="size-4 shrink-0" /><Reveal>Áreas anunciadas</Reveal>
        </button>
        <button type="button" onClick={() => setFitKey((k) => k + 1)} className={toolBtn} title="Ver todas as lojas">
          <LocateFixed className="size-4 shrink-0" /><Reveal>Todas as lojas</Reveal>
        </button>
      </div>

      {/* Em campo agora */}
      <div className="absolute left-3 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-10 max-w-[calc(100%-1.5rem)] sm:max-w-xs">
        {liveOpen && (
          <div className="mb-2 rounded-2xl border border-line bg-panel/95 backdrop-blur shadow-lg max-h-64 overflow-y-auto scroll-thin">
            {live.data?.length ? (
              <ul className="divide-y divide-line">
                {live.data.map((s) => (
                  <li key={s.id}>
                    <button type="button" className="w-full text-left px-3 py-2 hover:bg-panel-2"
                      onClick={() => s.lastPosition ? setFocus({ center: s.lastPosition, zoom: 16, key: Date.now() }) : navigate(`/percursos/${s.id}`)}>
                      <div className="text-sm font-medium text-ink truncate">{s.userName}</div>
                      <div className="text-xs text-ink-3 truncate">{s.storeName} · {s.state === 'NO_COMMUNICATION' ? 'sem sinal' : `ponto ${relative(s.lastPointReceivedAt)}`}</div>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="px-3 py-3 text-xs text-ink-3">Ninguém em campo agora. Quando um divulgador iniciar o percurso, ele aparece andando no mapa.</p>}
          </div>
        )}
        <button type="button" onClick={() => setLiveOpen((v) => !v)} className={floatBtn}>
          <span className={cx('relative flex size-2.5', !live.data?.length && 'opacity-40')}>
            {!!live.data?.length && <span className="absolute inline-flex size-full rounded-full bg-[#2563EB] opacity-60 animate-ping" />}
            <span className="relative inline-flex size-2.5 rounded-full bg-[#2563EB]" />
          </span>
          <Radio className="size-4 hidden sm:block" /><span className="hidden sm:inline">Em campo ·</span> {num(live.data?.length ?? 0)}
          {liveOpen ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </button>
      </div>

      {/* Cadastrar loja */}
      {can('stores.manage') && (
        <button type="button" onClick={() => setCreating(true)} title="Cadastrar loja"
          className="group absolute right-3 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-10 inline-flex items-center rounded-full bg-amarelo text-grafite p-2.5 hover:pr-4 h-12 font-semibold shadow-xl transition-all">
          <span className="flex items-center justify-center size-7 rounded-full bg-grafite text-amarelo shrink-0"><Plus className="size-4" /></span>
          <Reveal>Cadastrar loja</Reveal>
        </button>
      )}

      {creating && <StoreForm store={null} onClose={() => setCreating(false)}
        onSaved={(created) => { invalidateStores(); reloadStores(); setCreating(false); if (created) navigate(`/unidades/${created.id}`); }} />}
    </div>
  );
}

function Kpi({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div>
      <div className={cx('text-lg font-semibold tabular leading-tight', accent ? 'text-[#2563EB]' : 'text-ink')}>{value}</div>
      <div className="text-[11px] text-ink-3">{label}</div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-3 text-[10px] uppercase tracking-wide">{label}</dt>
      <dd className="font-semibold tabular">{value}</dd>
    </div>
  );
}
