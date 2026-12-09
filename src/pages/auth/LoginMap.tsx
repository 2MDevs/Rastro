import { useEffect, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';

/**
 * Fundo do login: mapa real (OpenFreeMap escuro, dados OpenStreetMap) com um percurso simulado.
 * O trajeto é montado na hora a partir das ruas do próprio mapa, então sempre segue ruas de verdade.
 * Tracejado = rota planejada; amarelo cheio = o que a equipe já percorreu. Sem dados reais de ninguém.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
const START: [number, number] = [-43.5625, -22.9025]; // Rio de Janeiro, zona oeste
const WALK_METERS = 2600;
const SPEED = 150; // metros simulados por segundo
const STREETS = ['minor', 'service', 'tertiary', 'secondary', 'primary', 'path'];

type LL = [number, number];

/** Panfleteiros fictícios: a tela de login é pública, então nada de fotos ou nomes reais da equipe */
export const CREW = [
  { name: 'Ana', color: '#F6D35C' }, { name: 'Bruno', color: '#8FD3C1' }, { name: 'Carla', color: '#F0A27A' },
  { name: 'Diego', color: '#A9B8F5' }, { name: 'Eduarda', color: '#E7A6D3' }, { name: 'Felipe', color: '#B8D98A' },
  { name: 'Gabi', color: '#F5C27A' }, { name: 'Hugo', color: '#9FD0F0' }, { name: 'Iara', color: '#D9B6F5' },
];

/** Etiqueta do mapa: foto (avatar ilustrado) + nome, com a ponta no lugar onde a pessoa está */
function crewMarker(p: { name: string; color: string }, live: boolean) {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:none;font-family:Poppins,system-ui,sans-serif';
  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:6px;padding:3px 10px 3px 3px;border-radius:999px;background:${live ? '#F6D35C' : 'rgba(20,20,19,.88)'};color:${live ? '#151514' : '#F4F2EA'};box-shadow:0 6px 18px rgba(0,0,0,.45);border:1px solid ${live ? '#F6D35C' : 'rgba(255,255,255,.12)'};font-size:12px;font-weight:600;white-space:nowrap">
      ${avatarSvg(p)}<span>${p.name}${live ? ' · em rota' : ''}</span>
    </div>
    <div style="width:2px;height:8px;background:${live ? '#F6D35C' : 'rgba(244,242,234,.5)'}"></div>
    <div style="width:8px;height:8px;border-radius:50%;background:${live ? '#F6D35C' : '#F4F2EA'};border:2px solid #0B0B0A"></div>`;
  return el;
}

/** Avatar ilustrado (rosto simples) na cor da pessoa */
export function avatarSvg(p: { color: string }, size = 24) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="border-radius:50%;flex:none;background:${p.color}"><circle cx="12" cy="9.5" r="4.2" fill="#151514" opacity=".78"/><path d="M3.5 22c1.2-4.6 4.6-6.6 8.5-6.6s7.3 2 8.5 6.6" fill="#151514" opacity=".78"/></svg>`;
}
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

/** Um ponto aleatório a até ~1 km do centro */
const around = (c: LL): LL => [c[0] + (Math.random() - 0.5) * 0.02, c[1] + (Math.random() - 0.5) * 0.016];

const line = (coords: LL[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } });
const lines = (all: LL[][]) => ({ type: 'FeatureCollection' as const, features: all.filter((c) => c.length > 1).map(line) });
const point = (c: LL) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: c } });

/** Panfletos por km na simulação (só para os números do login; não é dado da operação) */
export const FLYERS_PER_KM = 140;

export default function LoginMap({ onReady, onStats }: { onReady?: () => void; onStats?: (s: { km: number; people: number }) => void }) {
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
        container: el.current, style: STYLE, center: START, zoom: 14.4, pitch: 30, bearing: -15,
        interactive: false, attributionControl: { compact: true }, fadeDuration: 0,
      });
    } catch { return; } // sem WebGL: fica a ilustração

    const done: LL[][] = [];
    let doneMeters = 0, lastReport = 0;
    const report = (extra: number, force = false) => {
      const now = performance.now();
      if (!force && now - lastReport < 200) return;
      lastReport = now;
      onStats?.({ km: (doneMeters + extra) / 1000, people: Math.min(CREW.length, crewIdx) });
    };
    const pins: maplibregl.Marker[] = [];
    let crewIdx = 0;
    const nextPerson = () => CREW[crewIdx++ % CREW.length];
    const pinAt = (c: LL, live: boolean) => {
      const mk = new maplibregl.Marker({ element: crewMarker(nextPerson(), live), anchor: 'bottom' }).setLngLat(c).addTo(m);
      pins.push(mk);
      if (pins.length > 11) pins.shift()!.remove();
      return mk;
    };
    function run(from: LL) {
      const path = walkStreets(m, from);
      if (!path) { timer = setTimeout(() => alive && run(from), 1500); return; }
      const cum = [0];
      for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + meters(path[i - 1], path[i]));
      const len = cum[cum.length - 1];
      (m.getSource('plan') as GeoJSONSource).setData(line(path));
      if (!shownRef.current) { shownRef.current = true; setShown(true); onReady?.(); }

      if (still) {
        pinAt(path[path.length - 1], true);
        doneMeters += len; report(0, true);
        (m.getSource('walked') as GeoJSONSource).setData(lines([...done, path]));
        (m.getSource('head') as GeoJSONSource).setData(point(path[path.length - 1]));
        m.jumpTo({ center: path[Math.floor(path.length / 2)] });
        return;
      }
      const live = pinAt(path[0], true);
      const t0 = performance.now();
      let cam = m.getCenter().toArray() as LL;
      const frame = (now: number) => {
        if (!alive) return;
        const d = Math.min(len, ((now - t0) / 1000) * SPEED);
        const walked = sliceTo(path, cum, d);
        const head = walked[walked.length - 1];
        (m.getSource('walked') as GeoJSONSource).setData(lines([...done, walked]));
        (m.getSource('head') as GeoJSONSource).setData(point(head));
        live.setLngLat(head);
        report(d);
        // câmera acompanha a equipe devagar, como um vídeo
        cam = [cam[0] + (head[0] - cam[0]) * 0.02, cam[1] + (head[1] - cam[1]) * 0.02];
        m.jumpTo({ center: cam, bearing: m.getBearing() + 0.03 });
        if (d < len) { raf = requestAnimationFrame(frame); return; }
        done.push(path);
        doneMeters += len; report(0, true);
        // ao terminar, a etiqueta deixa de ser "em rota" e fica no ponto final do percurso
        const el = live.getElement(); const name = el.textContent?.split('·')[0].trim() ?? '';
        live.remove(); pins.splice(pins.indexOf(live), 1);
        pins.push(new maplibregl.Marker({ element: crewMarker(CREW.find((c) => c.name === name) ?? CREW[0], false), anchor: 'bottom' }).setLngLat(head).addTo(m));
        if (done.length > 10) done.shift(); // os percursos antigos ficam como cobertura, até 10
        timer = setTimeout(() => alive && run(around(START)), 1800);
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
        paint: { 'line-color': '#F6D35C', 'line-width': 3.5, 'line-opacity': 0.9 } });
      m.addLayer({ id: 'head-halo', type: 'circle', source: 'head', paint: { 'circle-radius': 18, 'circle-color': '#F6D35C', 'circle-opacity': 0.2, 'circle-blur': 0.6 } });
      // o ponto da pessoa vem na etiqueta (marcador); aqui só o brilho
      if (false) m.addLayer({ id: 'head', type: 'circle', source: 'head', paint: { 'circle-radius': 6, 'circle-color': '#F6D35C', 'circle-stroke-color': '#0B0B0A', 'circle-stroke-width': 2.5 } });
      m.once('idle', () => {
        if (!alive) return;
        // já abre com o que os panfleteiros percorreram antes, e um percurso acontecendo agora
        for (let i = 0; i < 6; i++) { const p = walkStreets(m, around(START)); if (p) { done.push(p); doneMeters += p.reduce((t, c, k) => (k ? t + meters(p[k - 1], c) : 0), 0); pinAt(p[p.length - 1], false); } }
        run(START);
      });
    });

    return () => { pins.forEach((p) => p.remove()); alive = false; cancelAnimationFrame(raf); if (timer) clearTimeout(timer); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={el} className={`absolute inset-0 transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />;
}
