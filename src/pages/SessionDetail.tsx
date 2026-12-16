import { useMemo, useState } from 'react';
import { TrackReportCard } from '../components/TrackReport';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Square } from 'lucide-react';
import { ApiError, get, patch, post, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLoad } from '../lib/useLoad';
import { useRealtime } from '../lib/events';
import { dateTime, distance, duration, plural, relative } from '../lib/format';
import { MapView, MapFeature } from '../components/map/MapView';
import { Legend } from '../components/map/LayerPanel';
import { useToast } from '../components/toast';
import { Badge, Button, Card, ErrorBox, Notice, PageHeader, Select, Spinner, Stat, useConfirm } from '../components/ui';
import { STATE_TONE } from './Sessions';

/** Ponto no meio da linha, pela distância percorrida */
function midpoint(c: [number, number][]): [number, number] {
  const d = (a: [number, number], b: [number, number]) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]);
  let total = 0;
  for (let i = 1; i < c.length; i++) total += d(c[i - 1], c[i]);
  let acc = 0;
  for (let i = 1; i < c.length; i++) {
    const s = d(c[i - 1], c[i]);
    if (acc + s >= total / 2 && s > 0) { const t = (total / 2 - acc) / s; return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t]; }
    acc += s;
  }
  return c[0];
}

export default function SessionDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const s = useLoad((sig) => get(`/api/tracking/sessions/${id}`, sig), [id]);
  const streets = useLoad((sig) => s.data ? get(`/api/campaigns/map/streets${qs({ campaignId: s.data.campaignId })}`, sig) : Promise.resolve({ features: [] }), [s.data?.campaignId]);
  const report = useLoad((sig) => get(`/api/tracking/sessions/${id}/report`, sig), [id]);
  const [showSpeed, setShowSpeed] = useState(true);
  const [fitKey] = useState(() => Date.now());
  useRealtime('tracking', (ev) => { if (ev?.sessionId === id || ev?.session?.id === id) { s.reload(true); report.reload(true); } }, [id]);

  const d = s.data;
  const route: MapFeature[] = useMemo(() => {
    if (!d?.track.segments.length) return [];
    const props = { sessionId: d.id, userName: d.userName, campaignName: d.campaignName, storeName: d.storeName, startedAt: d.startedAt, finishedAt: d.finishedAt, distanceM: d.track.distanceM };
    const est = (d.track.estimated ?? []) as { coordinates: [number, number][] }[];
    const levels = (d.track.passes ?? []) as { passes: number; lines: [number, number][][] }[];
    const runs = (report.data?.speedRuns ?? []) as any[];
    // velocidade no percurso amarelo: pontinho no começo de cada trecho de velocidade e o texto no meio (pela distância)
    const marks: MapFeature[] = [];
    if (showSpeed && runs.length) {
      runs.forEach((r, i) => {
        const c = r.coordinates as [number, number][];
        if (i > 0) marks.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c[0] }, properties: { mark: 'speedDot' } });
        marks.push({ type: 'Feature', geometry: { type: 'Point', coordinates: midpoint(c) }, properties: { mark: 'speedText', speedLabel: r.band === 'STOPPED' ? 'parado' : `${Math.round(r.avgKmh)} km/h` } });
      });
    }
    return [
      ...marks,
      ...(levels.length
        ? levels.map((l) => ({ type: 'Feature' as const, geometry: { type: 'MultiLineString', coordinates: l.lines }, properties: { ...props, passes: l.passes } }))
        : [{ type: 'Feature' as const, geometry: { type: 'MultiLineString', coordinates: d.track.segments }, properties: props }]),
      ...(est.length ? [{ type: 'Feature' as const, geometry: { type: 'MultiLineString', coordinates: est.map((e) => e.coordinates) }, properties: { ...props, estimated: true } }] : []),
    ];
  }, [d, showSpeed, report.data]);
  const live: MapFeature[] = d?.status === 'IN_PROGRESS' && d.lastPosition ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lastPosition.lng, d.lastPosition.lat] }, properties: { sessionId: d.id, userName: d.userName, accuracyM: d.lastPosition.accuracyM, stale: d.state === 'NO_COMMUNICATION', lastAt: d.lastPointReceivedAt } }] : [];

  async function finish() {
    if (!(await confirm.ask('Encerrar rastreamento', 'Encerrar este rastreamento em nome do responsável? Use quando a sessão ficou aberta por engano. Pontos que ainda estiverem no aparelho continuam podendo ser enviados.', 'Encerrar'))) return;
    try { await post(`/api/tracking/sessions/${id}/finish`, { reason: 'USER', note: 'Encerrada pela gestão' }); toast('ok', 'Rastreamento encerrado.'); s.reload(); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Não foi possível encerrar.'); }
  }

  async function changeKind(promoterKind: string) {
    try { await patch(`/api/tracking/sessions/${id}/kind`, { promoterKind }); toast('ok', 'Tipo do percurso alterado.'); s.reload(true); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Não foi possível alterar.'); }
  }

  if (s.error) return <ErrorBox onRetry={() => s.reload()}>{s.error}</ErrorBox>;
  if (!d) return <Spinner />;
  const end = d.finishedAt ?? d.lastPointCapturedAt;
  const seconds = end && d.startedAt ? (new Date(end).getTime() - new Date(d.startedAt).getTime()) / 1000 : null;
  const t = d.track;

  return (
    <div>
      {confirm.element}
      <Link to="/percursos" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink mb-3"><ArrowLeft className="size-4" /> Percursos</Link>
      <PageHeader title={`Percurso de ${d.userName}`} subtitle={<span className="inline-flex flex-wrap items-center gap-2"><Badge tone={STATE_TONE[d.state]}>{d.stateLabel}</Badge>{can('campaigns.manage')
            ? <Select aria-label="Tipo de divulgação" className="!py-0.5 !text-xs !w-auto" value={d.promoterKind} onChange={(e) => changeKind(e.target.value)}><option value="FOOT">A pé (panfletos)</option><option value="SOUND_CAR">Carro de som</option></Select>
            : <Badge tone="info">{d.promoterKindLabel}</Badge>}<Link className="hover:underline" to={`/campanhas/${d.campaignId}`}>{d.campaignName}</Link> · {d.storeName}</span>}
        actions={<>
          {can('tracking.view') && <a href={`/api/tracking/sessions/${id}/points.csv`}><Button icon={<Download className="size-4" />}>Pontos brutos (CSV)</Button></a>}
          {d.status === 'IN_PROGRESS' && can('campaigns.manage') && <Button variant="danger" icon={<Square className="size-4" />} onClick={finish}>Encerrar</Button>}
        </>} />
      {d.state === 'NO_COMMUNICATION' && <div className="mb-4"><Notice tone="warn">Sem comunicação desde {relative(d.lastPointReceivedAt ?? d.startedAt)}. O aparelho pode estar sem internet (os pontos chegam depois) ou o rastreamento parou.</Notice></div>}
      {d.state === 'SYNC_PENDING' && <div className="mb-4"><Notice tone="info">O aparelho informou {plural(d.pendingPointsReported, 'ponto ainda não enviado', 'pontos ainda não enviados')}. Eles aparecem aqui quando a internet voltar.</Notice></div>}
      {/* GPS ligado por bastante tempo sem deslocamento: deixa claro que a pessoa ficou parada (o mapa fica sem linha) */}
      {t.validPoints >= 10 && t.distanceM < 30 && (seconds ?? 0) >= 300 && (
        <div className="mb-4"><Notice tone="warn">
          Neste percurso o celular ficou <strong>parado no mesmo lugar</strong> ({duration(seconds)} com o GPS ligado e menos de 30 m de deslocamento).
          O GPS costuma "tremer" alguns metros em volta de quem está parado; isso não é desenhado como caminho nem conta na distância.
        </Notice></div>
      )}
      <Card padded={false} className="mb-5">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-5 p-4 sm:p-5">
          <Stat label="Distância válida" value={distance(t.distanceM)} hint={t.gaps ? plural(t.gaps, 'interrupção de sinal', 'interrupções de sinal') : 'sem interrupções de sinal'} />
          <Stat label="Duração" value={duration(seconds)} hint={`${dateTime(d.startedAt)} → ${d.finishedAt ? dateTime(d.finishedAt) : 'em andamento'}`} />
          <Stat label="Pontos válidos" value={`${t.validPoints} de ${t.totalPoints}`} hint={`${t.discarded.lowAccuracy} imprecisos · ${t.discarded.jumps} saltos · ${t.discarded.rejected} recusados`} />
          <Stat label="Precisão mediana" value={t.medianAccuracyM === null ? '—' : `± ${t.medianAccuracyM} m`} hint={`limite para contar: ${t.params.maxAccuracyM} m`} />
          <Stat label="Atraso de envio" value={t.avgSyncDelaySeconds === null ? '—' : duration(t.avgSyncDelaySeconds)} hint="média entre captura e recebimento" />
        </div>
      </Card>
      <div className="grid xl:grid-cols-[1fr_320px] gap-5">
        <Card padded={false} className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-line">
            <label className="inline-flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={showSpeed} onChange={(e) => setShowSpeed(e.target.checked)} disabled={!report.data?.speedRuns?.length} /> Mostrar a velocidade no percurso</label>
            {showSpeed && <span className="text-xs text-ink-3">Cada pontinho separa um trecho de velocidade; o número no meio é a velocidade média do trecho.</span>}
          </div>
          <MapView className="h-[55dvh] min-h-[320px] sm:h-[520px]" routes={route} live={live} streets={streets.data?.features ?? []} fitKey={`${fitKey}-${route.length}`} visible={{ stores: false, areas: false, pois: false }} />
          {(t.estimated?.length ?? 0) > 0 && (
            <p className="px-5 py-3 text-xs text-ink-3 border-t border-line">
              <strong className="text-ink-2">{t.estimated.length} trecho(s) sem sinal de GPS</strong> ({distance(t.estimated.reduce((s: number, e: any) => s + e.meters, 0))} em linha reta) aparecem <strong className="text-ink-2">tracejados</strong>: o celular ficou sem sinal de satélite (túnel, viaduto, prédios altos) e o RASTRO ligou os pontos pelo caminho mais provável nas ruas. Esses trechos são estimados e não entram na distância nem na cobertura.
            </p>
          )}
          {!route.length && <p className="px-5 py-3 text-sm text-ink-3 border-t border-line">Ainda não há trecho válido para desenhar. {t.totalPoints ? 'Os pontos recebidos estão fora do limite de precisão ou isolados.' : 'Nenhum ponto recebido.'}</p>}
        </Card>
        <div className="space-y-4">
          <Legend visible={{ stores: false, areas: false, streets: true, routes: true, pois: false, live: d.status === 'IN_PROGRESS' }} coverageKnown={(streets.data?.features ?? []).some((f: any) => f.properties.status)} />
          <Card title="Detalhes">
            <dl className="text-sm space-y-2">
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Aparelho</dt><dd className="text-ink text-right">{d.device?.name ?? '—'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Primeiro ponto</dt><dd className="text-ink">{dateTime(t.firstPointAt)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Último ponto</dt><dd className="text-ink">{dateTime(t.lastPointAt)}</dd></div>
              {d.finishReason && <div className="flex justify-between gap-2"><dt className="text-ink-3">Encerramento</dt><dd className="text-ink text-right">{d.finishReason}</dd></div>}
              {t.rejectedByReason.map((r: any) => <div key={r.reason} className="flex justify-between gap-2"><dt className="text-ink-3">Recusados: {r.reason}</dt><dd className="text-ink">{r.count}</dd></div>)}
            </dl>
            <p className="text-xs text-ink-3 mt-3">Trechos sem sinal (mais de {t.params.maxGapSeconds} s ou {t.params.maxGapMeters} m entre pontos) não são ligados no mapa.</p>
          </Card>
        </div>
      </div>
      <div className="mt-5">
        <TrackReportCard sessionId={d.id} report={report.data} error={report.error} onRetry={() => report.reload()} canExport={can('tracking.view')} />
      </div>
    </div>
  );
}
