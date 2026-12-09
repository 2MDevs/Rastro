import { useEffect, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';

/**
 * Fundo do login: mapa real (OpenFreeMap escuro, dados OpenStreetMap) com um percurso simulado.
 * O trajeto é montado na hora a partir das ruas do próprio mapa, então sempre segue ruas de verdade.
 * Tracejado = rota planejada; amarelo cheio = o que a equipe já percorreu. Sem dados reais de ninguém.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
const START: [number, number] = [-43.5625, -22.9025]; // Rio de Janeiro, zona oeste
const WALK_METERS = 1400;
const SPEED = 55; // metros simulados por segundo
const STREETS = ['minor', 'service', 'tertiary', 'secondary', 'primary', 'path'];

type LL = [number, number];
const key = (c: number[]) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`;

function meters(a: LL, b: LL) {
  const R = 6371000, r = Math.PI / 180;
  const x = (b[0] - a[0]) * r * Math.cos(((a[1] + b[1]) / 2) * r), y = (b[1] - a[1]) * r;
  return Math.hypot(x, y) * R;
}
const heading = (a: LL, b: LL) => Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180));

/** Liga os pontos das ruas visíveis num grafo e faz uma caminhada que evita repetir trechos */
export function walkStreets(m: MlMap, from: LL): LL[] | null {
  const feats = m.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation', filter: ['in', ['get', 'class'], ['literal', STREETS]] });
  const adj = new Map<string, Set<string>>();
  const pos = new Map<string, LL>();
  const link = (a: number[], b: number[]) => {
    const ka = key(a), kb = key(b);
    if (ka === kb) return;
    pos.set(ka, [a[0], a[1]]); pos.set(kb, [b[0], b[1]]);
    if (!adj.has(ka)) adj.set(ka, new Set());
    if (!adj.has(kb)) adj.set(kb, new Set());
    adj.get(ka)!.add(kb); adj.get(kb)!.add(ka);
  };
  for (const f of feats) {
    const g = f.geometry;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const l of lines) for (let i = 1; i < l.length; i++) link(l[i - 1], l[i]);
  }
  if (adj.size < 20) return null;

  // começa no cruzamento (nó com 3+ ligações) mais perto do ponto pedido
  let cur = '', best = Infinity;
  for (const [k, n] of adj) {
    if (n.size < 3) continue;
    const d = meters(pos.get(k)!, from);
    if (d < best) { best = d; cur = k; }
  }
  if (!cur) return null;

  const path: LL[] = [pos.get(cur)!];
  const used = new Set<string>();
  let prev = '', total = 0;
  for (let step = 0; step < 2000 && total < WALK_METERS; step++) {
    const here = pos.get(cur)!;
    const dir = prev ? heading(pos.get(prev)!, here) : Math.random() * Math.PI * 2;
    const options = [...adj.get(cur)!].filter((n) => n !== prev);
    if (!options.length) break;
    // prefere seguir reto e trechos novos, com um pouco de acaso para virar esquinas
    const scored = options.map((n) => {
      const turn = Math.abs(((heading(here, pos.get(n)!) - dir + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      const edge = cur < n ? cur + n : n + cur;
      return { n, edge, s: turn + (used.has(edge) ? 4 : 0) + Math.random() * 0.9 };
    }).sort((a, b) => a.s - b.s);
    const next = scored[0];
    used.add(next.edge);
    total += meters(here, pos.get(next.n)!);
    path.push(pos.get(next.n)!);
    prev = cur; cur = next.n;
  }
  return total > WALK_METERS * 0.5 ? path : null;
}

/** Trecho do caminho até a distância d (em metros) */
function sliceTo(path: LL[], cum: number[], d: number): LL[] {
  const out: LL[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    if (cum[i] <= d) { out.push(path[i]); continue; }
    const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    out.push([path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t]);
    break;
  }
  return out;
}

const line = (coords: LL[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } });
const lines = (all: LL[][]) => ({ type: 'FeatureCollection' as const, features: all.filter((c) => c.length > 1).map(line) });
const point = (c: LL) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: c } });

export default function LoginMap({ onReady }: { onReady?: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const shownRef = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    let m: MlMap;
    try {
      m = new maplibregl.Map({
        container: el.current, style: STYLE, center: START, zoom: 15.6, pitch: 50, bearing: -20,
        interactive: false, attributionControl: { compact: true }, fadeDuration: 0,
      });
    } catch { return; } // sem WebGL: fica a ilustração

    const done: LL[][] = [];
    function run(from: LL) {
      const path = walkStreets(m, from);
      if (!path) { timer = setTimeout(() => alive && run(from), 1500); return; }
      const cum = [0];
      for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + meters(path[i - 1], path[i]));
      const len = cum[cum.length - 1];
      (m.getSource('plan') as GeoJSONSource).setData(line(path));
      if (!shownRef.current) { shownRef.current = true; setShown(true); onReady?.(); }

      if (still) {
        (m.getSource('walked') as GeoJSONSource).setData(lines([...done, path]));
        (m.getSource('head') as GeoJSONSource).setData(point(path[path.length - 1]));
        m.jumpTo({ center: path[Math.floor(path.length / 2)] });
        return;
      }
      const t0 = performance.now();
      let cam = m.getCenter().toArray() as LL;
      const frame = (now: number) => {
        if (!alive) return;
        const d = Math.min(len, ((now - t0) / 1000) * SPEED);
        const walked = sliceTo(path, cum, d);
        const head = walked[walked.length - 1];
        (m.getSource('walked') as GeoJSONSource).setData(lines([...done, walked]));
        (m.getSource('head') as GeoJSONSource).setData(point(head));
        // câmera acompanha a equipe devagar, como um vídeo
        cam = [cam[0] + (head[0] - cam[0]) * 0.02, cam[1] + (head[1] - cam[1]) * 0.02];
        m.jumpTo({ center: cam, bearing: m.getBearing() + 0.03 });
        if (d < len) { raf = requestAnimationFrame(frame); return; }
        done.push(path);
        if (done.length > 4) done.shift(); // o rastro antigo fica como cobertura, até 4 percursos
        timer = setTimeout(() => alive && run(head), 1800);
      };
      raf = requestAnimationFrame(frame);
    }

    m.on('load', () => {
      m.addSource('plan', { type: 'geojson', data: lines([]) });
      m.addSource('walked', { type: 'geojson', data: lines([]) });
      m.addSource('head', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'plan', type: 'line', source: 'plan', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#F4F2EA', 'line-width': 2.5, 'line-opacity': 0.55, 'line-dasharray': [0.5, 2.5] } });
      m.addLayer({ id: 'walked-glow', type: 'line', source: 'walked', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#F6D35C', 'line-width': 14, 'line-opacity': 0.18, 'line-blur': 6 } });
      m.addLayer({ id: 'walked', type: 'line', source: 'walked', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#F6D35C', 'line-width': 4 } });
      m.addLayer({ id: 'head-halo', type: 'circle', source: 'head', paint: { 'circle-radius': 18, 'circle-color': '#F6D35C', 'circle-opacity': 0.2, 'circle-blur': 0.6 } });
      m.addLayer({ id: 'head', type: 'circle', source: 'head', paint: { 'circle-radius': 6, 'circle-color': '#F6D35C', 'circle-stroke-color': '#0B0B0A', 'circle-stroke-width': 2.5 } });
      m.once('idle', () => alive && run(START));
    });

    return () => { alive = false; cancelAnimationFrame(raf); if (timer) clearTimeout(timer); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={el} className={`absolute inset-0 transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />;
}
