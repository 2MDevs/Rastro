import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, ListFilter, LocateFixed, Radio, ChevronDown, ChevronUp, MapPin } from 'lucide-react';
import { useStoreView } from '../lib/storeView';
import { DEFAULT_FILTER, sameRules, setFilter, useMapFilter } from '../lib/mapFilter';
import { get, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLoad } from '../lib/useLoad';
import { useRealtime } from '../lib/events';
import { daysAgo, distance, num, pct, relative, today } from '../lib/format';
import { NetworkBar, loadBarConfig } from '../components/NetworkBar';
import type { Area, LatLng, SessionInfo } from '../lib/types';
import { MapView, MapFeature } from '../components/map/MapView';
import { invalidateStores, useStores } from '../components/filters';
import { cx } from '../components/ui';
import { StoreForm } from './Stores';

/**
 * Painel da Matriz (franqueadora) em mapa de tela cheia: ao abrir, todas as lojas da rede aparecem no mapa.
 * Passar o mouse numa loja mostra o resumo dela; clicar abre o painel da loja.
 * Botões flutuantes: cadastrar loja, mostrar as áreas anunciadas de todas as lojas e reenquadrar.
 * Quem está em campo aparece andando no mapa em tempo real.
 */

const floatBtn = 'pointer-events-auto inline-flex items-center gap-2 rounded-xl border border-line bg-panel/80 backdrop-blur-md px-3 h-10 text-sm font-medium text-ink shadow-lg hover:bg-panel-2';
/** Botões do mapa ficam recolhidos (só o ícone) e mostram o nome ao passar o mouse */
const toolBase = 'group pointer-events-auto inline-flex items-center rounded-xl border backdrop-blur-md px-3 h-10 text-sm font-medium shadow-lg transition-all';
const toolBtn = `${toolBase} border-line bg-panel/80 text-ink hover:bg-panel-2`;
const toolOn = `${toolBase} border-amarelo bg-amarelo text-grafite`;
function Reveal({ children }: { children: React.ReactNode }) {
  return <span className="max-w-0 overflow-hidden whitespace-nowrap transition-all duration-300 group-hover:max-w-48 group-hover:ml-2 group-focus-visible:max-w-48 group-focus-visible:ml-2">{children}</span>;
}

export default function FranchisorMap() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [bar, setBar] = useState(loadBarConfig);
  const period = useMemo(() => ({ from: daysAgo(bar.days - 1), to: today() }), [bar.days]);
  // Filtragem (lojas e camadas): definida na janela "Filtragem" ou pelos atalhos da lateral
  const { filter, shortcuts } = useMapFilter();
  // Painel de uma loja aberto (visão da loja): o mapa mostra só ela, com o zoom nela e o território dela
  const view = useStoreView();
  const ids = view ? [view.id] : filter.storeIds;
  const idsKey = ids === null ? '*' : ids.join(',');
  const none = ids !== null && !ids.length;
  const inScope = (storeId: string) => ids === null || ids.includes(storeId);
  const [creating, setCreating] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [focus, setFocus] = useState<{ center: LatLng; zoom?: number; key: number } | null>(null);

  const { stores, reload: reloadStores } = useStores();
  const dash = useLoad((s) => get(`/api/reports/dashboard${qs({ from: period.from, to: period.to })}`, s), [period.from, period.to]);
  const live = useLoad((s) => get<SessionInfo[]>(`/api/tracking/live`, s), []);
  const areas = useLoad((s) => ((filter.areas || view) && !none ? get<Area[]>('/api/territory/areas', s) : Promise.resolve(null)), [filter.areas, none, view?.id]);
  const routes = useLoad((s) => (filter.routes && !none && can('tracking.view') ? get(`/api/tracking/routes${qs({ storeIds: ids ?? undefined })}`, s) : Promise.resolve(null)), [filter.routes, idsKey]);
  // Percursos: todos, de todas as datas (o período da barra vale só para os números)
  const streets = useLoad((s) => (filter.streets && !none ? get(`/api/campaigns/map/streets${qs({ storeIds: ids ?? undefined })}`, s) : Promise.resolve(null)), [filter.streets, idsKey]);
  useRealtime('tracking', (ev) => { live.reload(true); if (filter.routes && ev?.type === 'session') routes.reload(true); }, [filter.routes, idsKey]);
  useRealtime('data', (ev) => {
    dash.reload(true);
    if (ev?.kind === 'areas' && filter.areas) areas.reload(true);
    if (['streets', 'coverage', 'campaigns'].includes(ev?.kind) && filter.streets) streets.reload(true);
  }, [filter.areas, filter.streets, idsKey]);

  const d = dash.data as any;
  const byStore = useMemo(() => new Map<string, any>((d?.stores ?? []).map((s: any) => [s.id, s])), [d]);
  const liveByStore = useMemo(() => {
    const m = new Map<string, SessionInfo[]>();
    for (const s of live.data ?? []) m.set(s.storeId, [...(m.get(s.storeId) ?? []), s]);
    return m;
  }, [live.data]);

  const mapStores = useMemo(() => stores.filter((s) => inScope(s.id)).map((s) => ({ id: s.id, name: s.name, code: s.code, location: s.location, live: liveByStore.get(s.id)?.length ?? 0 })), [stores, liveByStore, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveFeatures: MapFeature[] = useMemo(() => (live.data ?? []).filter((s) => s.lastPosition && inScope(s.storeId)).map((s) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [s.lastPosition!.lng, s.lastPosition!.lat] },
    properties: { sessionId: s.id, userName: s.userName, accuracyM: s.lastPosition!.accuracyM, stale: s.state === 'NO_COMMUNICATION' },
  })), [live.data, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const areaFeatures: MapFeature[] = useMemo(() => (areas.data ?? []).filter((a) => inScope(a.storeId)).map((a) => ({
    type: 'Feature', geometry: a.geometry, properties: { id: a.id, name: a.name, storeId: a.storeId },
  })), [areas.data, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Folga para as lojas não ficarem embaixo do resumo e dos botões flutuantes
  const fitPadding = useMemo(() => (window.innerWidth < 640 ? { top: 150, right: 40, bottom: 100, left: 40 } : { top: 110, right: 80, bottom: 100, left: 80 }), []);
  const located = stores.filter((s) => s.location).length;
  const missing = stores.length - located;
  const t = d?.totals;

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
    <div className="relative h-full rs-matriz-map">
      <MapView className="absolute inset-0" stores={mapStores} live={liveFeatures} areas={areaFeatures} liveLabels
        routes={(routes.data as any)?.features ?? []} streets={(streets.data as any)?.features ?? []}
        visible={{ stores: filter.stores || !!view, areas: filter.areas || !!view, streets: filter.streets, routes: filter.routes, live: filter.live, pois: false }}
        fitKey={`${fitKey}-${located}-${idsKey}-${areaFeatures.length}`} fitPadding={fitPadding} fitZoomOut={view ? 0 : window.innerWidth < 640 ? 0.3 : 1} navigation={false} focus={focus} storeTooltip={tooltip}
        onSelect={(s) => {
          if (s?.kind === 'store' || s?.kind === 'area') navigate(`/unidades/${s.kind === 'store' ? s.props.id : s.props.storeId}`);
          else if (s?.kind === 'live') navigate(`/percursos/${s.props.sessionId}`);
        }} />

      {/* Indicadores da rede: barra pequena no topo; o botão de configuração escolhe período e indicadores */}
      <NetworkBar config={bar} onConfig={setBar} data={{ totals: t, stores: stores.length, live: live.data?.length ?? 0, leaflets: t?.leafletsDelivered ?? null }} />
      {missing > 0 && (
        <Link to="/unidades" className="absolute left-[4.25rem] top-[calc(0.75rem+env(safe-area-inset-top))] z-10 hidden md:inline-flex items-center gap-1.5 h-11 rounded-full border border-line bg-panel/80 backdrop-blur-md shadow-lg px-3 text-xs text-warn hover:underline">
          <MapPin className="size-3.5" /> {missing} loja(s) sem localização
        </Link>
      )}

      {/* Botões do mapa (abaixo do zoom) */}
      <div className="absolute right-3 top-[calc(4.5rem+env(safe-area-inset-top))] max-sm:top-[5rem] z-10 flex flex-col items-end gap-2 pointer-events-none">
        {/* Filtragem do mapa: só o ícone; o nome abre ao passar o mouse. Ponto amarelo = filtro ligado */}
        <button type="button" onClick={() => navigate('/filtragem')} title="Filtragem do mapa" aria-label="Filtragem do mapa" className={cx(toolBtn, 'relative')}>
          <ListFilter className="size-4 shrink-0" /><Reveal>Filtragem</Reveal>
          {!sameRules(filter, DEFAULT_FILTER) && <span className="absolute -top-1 -right-1 size-2.5 rounded-full bg-amarelo border-2 border-panel" />}
        </button>
        {/* Atalhos de filtragem criados na janela "Filtragem" */}
        {shortcuts.map((sc) => {
          const on = sameRules(sc.rules, filter);
          return (
            <button key={sc.id} type="button" onClick={() => setFilter(sc.rules)} aria-pressed={on} title={sc.name}
              className={on ? toolOn : toolBtn}>
              <span className="size-4 shrink-0 flex items-center justify-center text-[11px] font-bold tracking-tight leading-none">{initials(sc.name)}</span>
              <Reveal>{sc.name}</Reveal>
            </button>
          );
        })}
        <button type="button" onClick={() => setFitKey((k) => k + 1)} className={toolBtn} title="Ver todas as lojas">
          <LocateFixed className="size-4 shrink-0" /><Reveal>Todas as lojas</Reveal>
        </button>
      </div>

      {/* Em campo agora */}
      <div className="absolute left-3 bottom-[calc(1.25rem+var(--rs-bar,0px)+env(safe-area-inset-bottom))] z-10 max-w-[calc(100%-1.5rem)] sm:max-w-xs">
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
          <Radio className="size-4 hidden sm:block" /><span>Em campo ·</span> {num(live.data?.length ?? 0)}
          {liveOpen ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </button>
      </div>

      {/* Cadastrar loja */}
      {can('stores.manage') && (
        <button type="button" onClick={() => setCreating(true)} title="Cadastrar loja"
          className="group absolute right-3 bottom-[calc(1.25rem+var(--rs-bar,0px)+env(safe-area-inset-bottom))] z-10 inline-flex items-center rounded-full bg-amarelo text-grafite p-2.5 hover:pr-4 h-12 font-semibold shadow-xl transition-all">
          <span className="flex items-center justify-center size-7 rounded-full bg-grafite text-amarelo shrink-0"><Plus className="size-4" /></span>
          <Reveal>Cadastrar loja</Reveal>
        </button>
      )}

      {creating && <StoreForm store={null} onClose={() => setCreating(false)}
        onSaved={(created) => { invalidateStores(); reloadStores(); setCreating(false); if (created) navigate(`/unidades/${created.id}`); }} />}
    </div>
  );
}

/** Iniciais do atalho no botão recolhido (ex.: "Só percursos" → SP) */
function initials(name: string) {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase();
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-3 text-[10px] uppercase tracking-wide">{label}</dt>
      <dd className="font-semibold tabular">{value}</dd>
    </div>
  );
}
