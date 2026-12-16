import { ArrowDownRight, ArrowUpRight, Download, Gauge, MapPin } from 'lucide-react';
import { distance, duration } from '../lib/format';
import { Button, Card, ErrorBox, Notice, Spinner, Stat } from './ui';

/** Cor de cada faixa de velocidade (mapa e listas) */
export const SPEED_COLORS: Record<string, string> = {
  STOPPED: '#9CA3AF', UP_TO_10: '#16A34A', '10_20': '#84CC16', '20_30': '#FACC15', '30_50': '#F97316', OVER_50: '#DC2626',
};

const hm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const kmh = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v)} km/h`);
const secs = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 1000;

export function SpeedLegend() {
  const items: [string, string][] = [['STOPPED', 'Parado'], ['UP_TO_10', 'até 10'], ['10_20', '10–20'], ['20_30', '20–30'], ['30_50', '30–50'], ['OVER_50', '50+']];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
      {items.map(([k, l]) => <span key={k} className="inline-flex items-center gap-1"><span className="inline-block w-4 h-1.5 rounded" style={{ background: SPEED_COLORS[k] }} />{l}</span>)}
      <span>km/h</span>
    </div>
  );
}

/**
 * Relatório do trecho: velocidade (onde acelerou e onde desacelerou) e as ruas em sequência.
 * Calculado pelo servidor e guardado no banco.
 */
export function TrackReportCard({ sessionId, report, error, onRetry, canExport }: { sessionId: string; report: any; error?: string | null; onRetry: () => void; canExport: boolean }) {
  if (error) return <Card title="Relatório do trecho"><ErrorBox onRetry={onRetry}>{error}</ErrorBox></Card>;
  if (!report) return <Card title="Relatório do trecho"><Spinner /></Card>;
  const r = report;
  if (r.status === 'NO_DATA') return <Card title="Relatório do trecho"><p className="text-sm text-ink-3">Ainda não há trecho válido para medir a velocidade e as ruas.</p></Card>;
  const total = r.bands.reduce((s: number, b: any) => s + b.seconds, 0) || 1;
  const moving = r.speedRuns.filter((x: any) => x.band !== 'STOPPED');
  return (
    <div className="space-y-5">
      <Card title={<span className="flex items-center gap-2"><Gauge className="size-4" /> Velocidade do percurso</span>} padded={false}
        actions={canExport && <a href={`/api/tracking/sessions/${sessionId}/report.csv?type=speed`}><Button variant="ghost" icon={<Download className="size-4" />}>CSV</Button></a>}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 px-4 sm:px-5 pb-4">
          <Stat label="Velocidade média" value={kmh(r.avgSpeedKmh)} hint="só o tempo em movimento" />
          <Stat label="Velocidade máxima" value={kmh(r.maxSpeedKmh)} hint="medida em janelas de ~20 s" />
          <Stat label="Em movimento" value={duration(r.movingSeconds)} />
          <Stat label="Parado" value={duration(r.stoppedSeconds)} />
        </div>
        {/* tempo em cada faixa */}
        <div className="px-4 sm:px-5 pb-4">
          <div className="flex h-3 rounded overflow-hidden" role="img" aria-label="Tempo em cada faixa de velocidade">
            {r.bands.filter((b: any) => b.seconds > 0).map((b: any) => <div key={b.band} title={`${b.label}: ${duration(b.seconds)}`} style={{ width: `${(b.seconds / total) * 100}%`, background: SPEED_COLORS[b.band] }} />)}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
            {r.bands.filter((b: any) => b.seconds > 0).map((b: any) => <span key={b.band} className="inline-flex items-center gap-1"><span className="inline-block size-2 rounded-full" style={{ background: SPEED_COLORS[b.band] }} />{b.label}: {duration(b.seconds)} · {distance(b.distanceM)}</span>)}
          </div>
        </div>
        <div className="border-t border-line px-4 sm:px-5 py-3">
          <div className="text-xs font-medium text-ink-2 mb-2">Onde acelerou e onde desacelerou</div>
          {r.speedRuns.length <= 1 && <p className="text-xs text-ink-3">Velocidade parecida o percurso todo{moving[0] ? ` (${moving[0].label.toLowerCase()})` : ''}.</p>}
          {r.speedRuns.length > 1 && (
            <ol className="space-y-1.5 text-sm">
              {r.speedRuns.map((x: any) => (
                <li key={x.seq} className="flex items-start gap-2">
                  <span className="tabular text-xs text-ink-3 w-11 pt-0.5 shrink-0">{hm(x.startedAt)}</span>
                  <span className="mt-1.5 inline-block size-2.5 rounded-full shrink-0" style={{ background: SPEED_COLORS[x.band] }} />
                  <span className="min-w-0">
                    {x.change === 'UP' && <ArrowUpRight className="inline size-4 text-danger -mt-0.5" aria-label="acelerou" />}
                    {x.change === 'DOWN' && <ArrowDownRight className="inline size-4 text-accent-ink -mt-0.5" aria-label="desacelerou" />}
                    <span className="text-ink">{x.change === 'UP' ? 'Acelerou: ' : x.change === 'DOWN' ? (x.band === 'STOPPED' ? 'Parou' : 'Desacelerou: ') : ''}{x.band === 'STOPPED' ? (x.change === 'DOWN' ? '' : 'Parado') : `${kmh(x.avgKmh)} em média`}</span>
                    <span className="text-ink-3"> · {duration(secs(x.startedAt, x.endedAt))}{x.band !== 'STOPPED' ? ` · ${distance(x.distanceM)}` : ''}{x.street ? ` · ${x.street}` : ''}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </Card>

      <Card title={<span className="flex items-center gap-2"><MapPin className="size-4" /> Ruas percorridas, em sequência</span>} padded={false}
        actions={canExport && <a href={`/api/tracking/sessions/${sessionId}/report.csv?type=streets`}><Button variant="ghost" icon={<Download className="size-4" />}>CSV</Button></a>}>
        {r.status === 'NO_STREETS' && <div className="px-4 sm:px-5 pb-3"><Notice tone="warn">O serviço de mapa das ruas não respondeu agora. A velocidade já está calculada; os nomes das ruas aparecem quando ele voltar.</Notice></div>}
        {r.status === 'OK' && (
          <>
            <p className="px-4 sm:px-5 pb-3 text-sm text-ink-2">
              {r.streets.filter((v: any) => v.name).map((v: any) => v.name).join(' → ') || 'Nenhuma rua com nome no mapa.'}
            </p>
            <ol className="border-t border-line divide-y divide-line text-sm">
              {r.streets.map((v: any) => (
                <li key={v.seq} className="px-4 sm:px-5 py-2 flex items-baseline gap-3">
                  <span className="tabular text-xs text-ink-3 w-6 shrink-0">{v.seq}.</span>
                  <span className="flex-1 min-w-0">
                    <span className={v.name ? 'text-ink' : 'text-ink-3 italic'}>{v.name ?? 'Fora das ruas do mapa'}</span>
                    <span className="block text-xs text-ink-3">{v.highwayLabel ? `${v.highwayLabel} · ` : ''}{hm(v.startedAt)} → {hm(v.endedAt)} · {distance(v.distanceM)} · {kmh(v.avgKmh)} em média{v.maxKmh ? `, máx. ${kmh(v.maxKmh)}` : ''}</span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </Card>
    </div>
  );
}
