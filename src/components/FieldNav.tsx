import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, LocateFixed, Map as MapIcon, X } from 'lucide-react';
import { ApiError, get } from '../lib/api';
import { nativeBridge } from '../lib/nativeApp';
import { AreaGuard, areaPosition } from '../lib/areaGuard';
import { MapView, MapFeature } from './map/MapView';
import { cx } from './ui';

/**
 * Mapa de navegação do divulgador (pensado para o carro de som): o mapa segue o carro, inclinado e virado para
 * onde ele vai (como num GPS de carro), com a área da campanha, as ruas anunciadas e o caminho já feito.
 * Ao sair da área, avisa com voz e som (tela ligada) e, no app Android, com notificação mesmo com a tela apagada.
 */

export interface NavData {
  active: boolean;
  promoterKind: 'FOOT' | 'SOUND_CAR';
  area: { name: string; geometry: any } | null;
  store: { name: string; lat: number; lng: number } | null;
  streets: { name: string | null; geometry: any }[];
  track: [number, number][][];
  outsideMarginM: number;
}

/** Dados do mapa (atualiza a cada 30 s) e área enviada ao app Android para o aviso com a tela apagada */
export function useFieldNav(pass: any) {
  const [nav, setNav] = useState<NavData | null>(null);
  const active = !!pass?.active;
  useEffect(() => {
    if (!active) { setNav(null); (nativeBridge() as any)?.setArea?.('', '', 0); return; }
    let stop = false;
    const load = () => get<NavData>('/api/field/nav').then((d) => { if (!stop) setNav(d); }, (err) => { if (err instanceof ApiError && err.status === 401) setNav(null); });
    load();
    const t = setInterval(load, 30_000);
    return () => { stop = true; clearInterval(t); };
  }, [active, pass?.sessionId]);
  // App Android: guarda a área para avisar mesmo com a tela apagada
  useEffect(() => {
    const b = nativeBridge() as any;
    if (!b?.setArea || !nav?.active) return;
    b.setArea(pass?.sessionId ?? '', nav.area ? JSON.stringify(nav.area.geometry) : '', nav.outsideMarginM ?? 30);
  }, [nav?.area?.geometry, pass?.sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  return nav;
}

function speak(text: string) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pt-BR';
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.speak(u);
  } catch { /* sem voz no aparelho */ }
}
function beep(ctx: AudioContext | null, times = 3) {
  if (!ctx) return;
  for (let i = 0; i < times; i++) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; o.type = 'square';
    g.gain.value = 0.15;
    o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime + i * 0.45;
    o.start(t); o.stop(t + 0.25);
  }
}

interface Pos { lng: number; lat: number; accuracy: number; speedKmh: number | null; bearing: number | null }

export function FieldNav({ nav, onClose }: { nav: NavData; onClose: () => void }) {
  const [pos, setPos] = useState<Pos | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [outside, setOutside] = useState<boolean | null>(null);
  const [follow, setFollow] = useState(true);
  const guard = useRef<AreaGuard | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const lastBearing = useRef<number | null>(null);

  // som liberado pelo toque que abriu o mapa
  useEffect(() => {
    try { audio.current = new (window.AudioContext || (window as any).webkitAudioContext)(); } catch { audio.current = null; }
    return () => { audio.current?.close().catch(() => {}); };
  }, []);

  // tela sempre ligada enquanto o mapa está aberto
  useEffect(() => {
    let lock: any = null;
    const ask = () => (navigator as any).wakeLock?.request('screen').then((l: any) => { lock = l; }, () => {});
    ask();
    const vis = () => { if (document.visibilityState === 'visible') ask(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release?.().catch(() => {}); };
  }, []);

  useEffect(() => { guard.current = nav.area ? new AreaGuard(nav.area.geometry, nav.outsideMarginM ?? 30) : null; }, [nav.area?.geometry]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!navigator.geolocation) { setGpsError('Este aparelho não informa a localização para o mapa.'); return; }
    const id = navigator.geolocation.watchPosition((p) => {
      const c = p.coords;
      const moving = c.speed !== null && c.speed > 1.5;
      if (moving && c.heading !== null && !Number.isNaN(c.heading)) lastBearing.current = c.heading;
      const next: Pos = { lng: c.longitude, lat: c.latitude, accuracy: c.accuracy, speedKmh: c.speed === null ? null : c.speed * 3.6, bearing: lastBearing.current };
      setPos(next); setGpsError(null);
      if (guard.current && c.accuracy <= 60) {
        const ch = guard.current.update(next.lng, next.lat);
        setOutside(guard.current.outside);
        if (ch > 0) { beep(audio.current); navigator.vibrate?.([600, 250, 600, 250, 600]); speak('Atenção: você saiu da área da campanha. Volte para a área marcada no mapa.'); }
        if (ch < 0) { speak('Você voltou para a área da campanha.'); }
      }
    }, (err) => setGpsError(err.code === 1 ? 'Permita a localização para ver você no mapa.' : 'Procurando o sinal do GPS...'), { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  const areas: MapFeature[] = useMemo(() => nav.area ? [{ type: 'Feature', geometry: nav.area.geometry, properties: { name: nav.area.name } }] : [], [nav.area]);
  const streets: MapFeature[] = useMemo(() => nav.streets.map((s) => ({ type: 'Feature' as const, geometry: s.geometry, properties: { name: s.name, status: null } })), [nav.streets]);
  const routes: MapFeature[] = useMemo(() => nav.track.length ? [{ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: nav.track }, properties: {} }] : [], [nav.track]);
  const live: MapFeature[] = pos ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [pos.lng, pos.lat] }, properties: { accuracyM: pos.accuracy } }] : [];
  const stores = nav.store ? [{ id: 'loja', name: nav.store.name, code: '', location: { lat: nav.store.lat, lng: nav.store.lng } }] : [];
  const edge = pos && nav.area ? areaPosition(nav.area.geometry, pos.lng, pos.lat) : null;

  return (
    <div className="fixed inset-0 z-50 bg-black">
      <MapView className="absolute inset-0" areas={areas} streets={streets} routes={routes} live={live} stores={stores} navigation={false}
        follow={follow && pos ? { lng: pos.lng, lat: pos.lat, bearing: pos.bearing } : null}
        fitKey={pos ? undefined : 'nav'} visible={{ pois: false }} />

      {/* topo: situação na área */}
      <div className="absolute top-0 inset-x-0 p-3 pointer-events-none" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        {outside ? (
          <div className="rounded-2xl bg-danger text-white px-4 py-3 shadow-lg flex items-center gap-3 ring-4 ring-danger/40">
            <AlertTriangle className="size-7 shrink-0" />
            <div><div className="font-semibold text-lg leading-tight">Você saiu da área</div><div className="text-sm opacity-90">Volte para a área marcada{edge ? ` (${Math.round(edge.edgeM)} m da borda)` : ''}.</div></div>
          </div>
        ) : (
          <div className="rounded-2xl bg-panel/90 backdrop-blur border border-line px-4 py-2.5 shadow flex items-center gap-2">
            {nav.area ? <CheckCircle2 className={cx('size-5', outside === false ? 'text-ok' : 'text-ink-3')} /> : <MapIcon className="size-5 text-ink-3" />}
            <div className="text-sm text-ink truncate">{nav.area ? (outside === false ? `Dentro da área: ${nav.area.name}` : `Área: ${nav.area.name}`) : 'Esta campanha não tem área marcada'}</div>
          </div>
        )}
        {gpsError && <div className="mt-2 rounded-xl bg-warn text-black px-3 py-2 text-sm">{gpsError}</div>}
      </div>

      {/* baixo: velocidade e botões (acima da escala e dos créditos do mapa) */}
      <div className="absolute inset-x-0 px-3 flex items-end justify-between gap-3" style={{ bottom: 'calc(max(12px, env(safe-area-inset-bottom)) + 28px)' }}>
        <div className="rounded-2xl bg-panel/95 backdrop-blur border border-line px-4 py-2 text-center min-w-[88px] shadow">
          <div className="text-3xl font-semibold tabular text-ink leading-none">{pos?.speedKmh === null || pos?.speedKmh === undefined ? '—' : Math.round(pos.speedKmh)}</div>
          <div className="text-[11px] text-ink-3 mt-0.5">km/h</div>
        </div>
        <div className="flex flex-col gap-2 items-end">
          {!follow
            ? <button aria-label="Centralizar no carro" className="size-12 rounded-full bg-amarelo text-grafite shadow flex items-center justify-center" onClick={() => setFollow(true)}><LocateFixed className="size-6" /></button>
            : <button className="h-10 px-3 rounded-full bg-panel/95 border border-line text-sm text-ink shadow" onClick={() => setFollow(false)}>Mover o mapa</button>}
          <button className="h-10 px-4 rounded-full bg-panel/95 border border-line text-sm text-ink shadow inline-flex items-center gap-1.5" onClick={onClose}><X className="size-4" /> Fechar mapa</button>
        </div>
      </div>
    </div>
  );
}
