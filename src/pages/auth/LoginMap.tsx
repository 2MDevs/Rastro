import { useEffect, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { at, clip, coverageWalk, emptyGraph, link, P, Story, WALKER } from './fieldStory';
import { walkerPill } from './walkerPill';

/**
 * Fundo do login: mapa real (OpenFreeMap escuro, dados OpenStreetMap) com uma simulação do produto:
 * um território planejado e uma panfleteira cobrindo as ruas dele, ao vivo. As ruas vêm do próprio mapa.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
const START: P = [-43.5625, -22.9025]; // Rio de Janeiro, zona oeste
const HALF: P = [0.0036, 0.0026];      // território de ~740 m × 580 m
const SPEED = 60;                      // metros simulados por segundo (igual à ilustração)
const STREETS = ['minor', 'service', 'tertiary', 'secondary', 'primary'];

export type Stats = { km: number; coverage: number };

export function meters(a: P, b: P) {
  const R = 6371000, r = Math.PI / 180;
  const x = (b[0] - a[0]) * r * Math.cos(((a[1] + b[1]) / 2) * r), y = (b[1] - a[1]) * r;
  return Math.hypot(x, y) * R;
}
const key = (c: number[]) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`;

/** Grafo das ruas do território, a partir das ruas que o mapa já carregou */
export function territoryStory(m: Pick<MlMap, 'querySourceFeatures'>, center: P): Story | null {
  const feats = m.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation', filter: ['in', ['get', 'class'], ['literal', STREETS]] });
  const g = emptyGraph();
  for (const f of feats) {
    const geom = f.geometry;
    const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
    for (const l of lines) for (let i = 1; i < l.length; i++) link(g, key(l[i - 1]), [l[i - 1][0], l[i - 1][1]], key(l[i]), [l[i][0], l[i][1]]);
  }
  const inside = (p: P) => Math.abs(p[0] - center[0]) <= HALF[0] && Math.abs(p[1] - center[1]) <= HALF[1];
  const t = clip(g, inside);
  if (t.adj.size < 25) return null;
  // começa no cruzamento mais perto do meio da borda de baixo do território
  const corner: P = [center[0], center[1] - HALF[1]];
  let start = '', best = Infinity;
  for (const [k, ns] of t.adj) { const d = meters(t.pos.get(k)!, corner); if (ns.size >= 2 && d < best) { best = d; start = k; } }
  return coverageWalk(t, meters, start);
}

const line = (coords: P[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } });
const multi = (segs: [P, P][]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'MultiLineString' as const, coordinates: segs } });
const box = (c: P) => {
  const [w, s, e, n] = [c[0] - HALF[0], c[1] - HALF[1], c[0] + HALF[0], c[1] + HALF[1]];
  return { type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } };
};

export default function LoginMap({ onReady, onStats }: { onReady?: () => void; onStats?: (s: Stats) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, alive = true, timer: ReturnType<typeof setTimeout> | undefined, tries = 0, lastReport = 0;
    let m: MlMap;
    try {
      m = new maplibregl.Map({ container: el.current, style: STYLE, center: START, zoom: 15.2, pitch: 0, interactive: false, attributionControl: { compact: true }, fadeDuration: 0 });
    } catch { return; } // sem WebGL: fica a ilustração
    const pill = new maplibregl.Marker({ element: walkerPill(WALKER), anchor: 'bottom' });

    const frame = (story: Story, t0: number) => (now: number) => {
      if (!alive) return;
      const len = story.cum[story.cum.length - 1];
      const d = still ? len : Math.min(len, ((now - t0) / 1000) * SPEED);
      const s = at(story, d);
      (m.getSource('trail') as GeoJSONSource).setData(line(s.trail));
      pill.setLngLat(s.head);
      if (now - lastReport > 150 || d >= len) { lastReport = now; onStats?.({ km: d / 1000, coverage: s.coverage }); }
      if (still) return;
      if (d < len) { raf = requestAnimationFrame(frame(story, t0)); return; }
      // território coberto: pausa e recomeça
      timer = setTimeout(() => { if (alive) raf = requestAnimationFrame(frame(story, performance.now())); }, 3500);
    };

    const start = () => {
      const story = territoryStory(m, START);
      if (!story) { if (++tries < 8) timer = setTimeout(() => alive && start(), 1200); return; }
      // todas as ruas do território (o que precisa ser coberto)
      (m.getSource('streets') as GeoJSONSource).setData(multi(story.edges[story.edges.length - 1]));
      pill.setLngLat(story.path[0]).addTo(m);
      const tag = document.createElement('div');
      tag.textContent = 'TERRITÓRIO · SETOR 3';
      tag.style.cssText = 'font:600 12px Poppins,system-ui,sans-serif;letter-spacing:.12em;color:#F6D35C;pointer-events:none;white-space:nowrap';
      new maplibregl.Marker({ element: tag, anchor: 'bottom-right', offset: [0, -8] }).setLngLat([START[0] + HALF[0], START[1] + HALF[1]]).addTo(m);
      setShown(true); onReady?.();
      raf = requestAnimationFrame(frame(story, performance.now()));
    };

    m.on('load', () => {
      m.addSource('area', { type: 'geojson', data: box(START) });
      m.addSource('streets', { type: 'geojson', data: multi([]) });
      m.addSource('trail', { type: 'geojson', data: line([]) });
      m.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#F6D35C', 'fill-opacity': 0.06 } });
      m.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#F6D35C', 'line-width': 1.5, 'line-opacity': 0.7, 'line-dasharray': [3, 3] } });
      m.addLayer({ id: 'streets', type: 'line', source: 'streets', layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#F4F2EA', 'line-width': 2, 'line-opacity': 0.35, 'line-dasharray': [0.6, 2.2] } });
      m.addLayer({ id: 'trail-glow', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#F6D35C', 'line-width': 14, 'line-opacity': 0.16, 'line-blur': 6 } });
      m.addLayer({ id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#F6D35C', 'line-width': 4 } });
      // território acima do cartão de login
      const h = el.current?.clientHeight ?? 800, w = el.current?.clientWidth ?? 1200;
      m.fitBounds([[START[0] - HALF[0], START[1] - HALF[1]], [START[0] + HALF[0], START[1] + HALF[1]]],
        { padding: { top: w < 640 ? 160 : 140, bottom: h * (w < 640 ? 0.58 : 0.5), left: 40, right: 40 }, duration: 0 });
      m.once('idle', () => alive && start());
    });

    return () => { alive = false; cancelAnimationFrame(raf); if (timer) clearTimeout(timer); pill.remove(); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={el} className={`absolute inset-0 transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />;
}
