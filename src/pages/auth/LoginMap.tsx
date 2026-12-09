import { useEffect, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { at, clip, coverageWalk, emptyGraph, healSeams, link, P, Story, WALKER } from './fieldStory';
import { storePin, walkerPill } from './walkerPill';

/**
 * Fundo do login: mapa real (OpenFreeMap escuro, dados OpenStreetMap) com uma simulação do produto:
 * um território planejado e uma panfleteira cobrindo as ruas dele, ao vivo. As ruas vêm do próprio mapa.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
// Copacabana (Rio de Janeiro): loja fictícia perto da Rua Barata Ribeiro, território ao redor dela
export const STORE: P = [-43.1858, -22.9668];
const START: P = STORE;
const HALF: P = [0.0034, 0.0024];      // território de ~700 m × 530 m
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
  // só o que está perto do território (a costura compara pedaços entre si)
  const near = clip(g, (p) => Math.abs(p[0] - center[0]) <= HALF[0] * 1.6 && Math.abs(p[1] - center[1]) <= HALF[1] * 1.6);
  healSeams(near, meters);
  const t = clip(near, inside);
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

/** Recolore o estilo escuro do OpenFreeMap com as cores do Rastro (grafite, amarelo só nos dados) e tira ícones de terceiros */
export function rastroLook(m: MlMap) {
  const set = (id: string, prop: string, v: unknown) => { try { m.setPaintProperty(id, prop, v); } catch { /* camada sem a propriedade */ } };
  for (const l of m.getStyle().layers ?? []) {
    const id = l.id.toLowerCase();
    if (l.type === 'background') set(l.id, 'background-color', '#121211');
    else if (l.type === 'fill') {
      if (/water|ocean|sea/.test(id)) set(l.id, 'fill-color', '#15191C');
      else if (/park|wood|forest|grass|landcover|green/.test(id)) { set(l.id, 'fill-color', '#151813'); set(l.id, 'fill-opacity', 0.9); }
      else if (/building/.test(id)) { set(l.id, 'fill-color', '#1B1A18'); set(l.id, 'fill-outline-color', '#24231F'); }
      else set(l.id, 'fill-color', '#141413');
    } else if (l.type === 'fill-extrusion') m.setLayoutProperty(l.id, 'visibility', 'none');
    else if (l.type === 'line') {
      if (/water|river|stream/.test(id)) set(l.id, 'line-color', '#15191C');
      else if (/boundary|admin/.test(id)) set(l.id, 'line-opacity', 0.25);
      else if (/motorway|trunk|primary|secondary/.test(id)) set(l.id, 'line-color', '#3D3B35');
      else set(l.id, 'line-color', '#2E2D29');
    } else if (l.type === 'symbol') {
      if ((l.layout as any)?.['icon-image']) m.setLayoutProperty(l.id, 'visibility', 'none');
      set(l.id, 'text-color', /water|ocean|sea/.test(id) ? '#4A5560' : '#7C7A72');
      set(l.id, 'text-halo-color', '#0B0B0A');
    }
  }
}

export default function LoginMap({ onReady, onStats, styleUrl = STYLE }: { onReady?: () => void; onStats?: (s: Stats) => void; styleUrl?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, alive = true, timer: ReturnType<typeof setTimeout> | undefined, tries = 0, lastReport = 0;
    let m: MlMap;
    try {
      m = new maplibregl.Map({ container: el.current, style: styleUrl, center: START, zoom: 15.4, pitch: 0, interactive: false, attributionControl: { compact: true }, fadeDuration: 0 });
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
      // no celular, embaixo do território (em cima ficam os números)
      const wideNow = (el.current?.clientWidth ?? 1200) >= 1024;
      new maplibregl.Marker({ element: tag, anchor: wideNow ? 'bottom-right' : 'top-right', offset: [0, wideNow ? -8 : 8] })
        .setLngLat([START[0] + HALF[0], START[1] + (wideNow ? HALF[1] : -HALF[1])]).addTo(m);
      setShown(true); onReady?.();
      raf = requestAnimationFrame(frame(story, performance.now()));
    };

    m.on('load', () => {
      rastroLook(m);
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
      new maplibregl.Marker({ element: storePin(), anchor: 'bottom' }).setLngLat(STORE).addTo(m);
      // território ao lado do cartão (computador) ou acima dele (celular)
      const h = el.current?.clientHeight ?? 800, w = el.current?.clientWidth ?? 1200;
      const side = w >= 1024;
      m.fitBounds([[START[0] - HALF[0], START[1] - HALF[1]], [START[0] + HALF[0], START[1] + HALF[1]]],
        { padding: side ? { top: 150, bottom: 70, left: Math.min(620, w * 0.45), right: 60 } : { top: 160, bottom: h * 0.58, left: 24, right: 24 }, duration: 0 });
      m.once('idle', () => alive && start());
    });

    return () => { alive = false; cancelAnimationFrame(raf); if (timer) clearTimeout(timer); pill.remove(); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // estilo em linha: o CSS do MapLibre põe position:relative no contêiner, e sem isso o mapa fica com altura 0
  return <div ref={el} className={`transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`} style={{ position: 'absolute', inset: 0 }} aria-hidden="true" />;
}
