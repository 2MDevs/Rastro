import { useEffect, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { ANA, at, CAR, clip, coverageWalk, emptyGraph, healSeams, link, P, splitCrossings, Story, pathStory } from './fieldStory';
import { startMarker, storePin, walkerPill } from './walkerPill';

/**
 * Fundo do login: mapa real (OpenFreeMap escuro, dados OpenStreetMap) na orla do Recreio dos Bandeirantes,
 * nas cores do Rastro. Por cima, uma simulação: a Ana panfletando pelas ruas do bairro e um carro de som
 * na avenida da praia, cada um com o ponto onde o percurso começou, e a loja. As ruas vêm do próprio mapa.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
// Recreio dos Bandeirantes (Rio de Janeiro): o que aparece na tela (terra em cima, mar embaixo à direita)
const VIEW: [P, P] = [[-43.4750, -23.0370], [-43.4470, -23.0210]];
// no celular só cabe o bairro da Ana, a loja e um pedaço da orla
const VIEW_PHONE: [P, P] = [[-43.4680, -23.0300], [-43.4530, -23.0180]];
export const STORE: P = [-43.4648, -23.0226];       // loja fictícia
/**
 * Percurso da Ana: zigue-zague por quatro ruas paralelas do Recreio (Eng. Haroldo Cavalcanti, Clóvis Salgado,
 * Professor Hermes Lima e Demóstenes Madureira de Pinho), indo numa e voltando na seguinte, até a Av. Gláucio Gil. Coordenadas tiradas das ruas do OpenStreetMap, para cada linha cair em cima da rua.
 */
const ANA_ROUTE: P[] = [
  [-43.463338, -23.022199], [-43.462600, -23.021924], [-43.461807, -23.021678], [-43.461228, -23.021490],
  [-43.459607, -23.020962], [-43.458819, -23.020694], [-43.458521, -23.021473], [-43.460766, -23.022167],
  [-43.461227, -23.022320], [-43.462675, -23.022798], [-43.463052, -23.022948], [-43.462567, -23.024219],
  [-43.461228, -23.023767], [-43.460305, -23.023450], [-43.458325, -23.022848], [-43.458037, -23.022741],
  [-43.457745, -23.023505], [-43.458357, -23.023703], [-43.461227, -23.024665], [-43.462264, -23.025011],
];
const CAR_FROM: P = [-43.4760, -23.0290];            // carro de som sai do lado do Pontal, pela avenida da praia
const CAR_FROM_PHONE: P = [-43.4650, -23.0270];      // no celular ele já sai dentro da tela, na orla perto da Ana
const SPEED = { ana: 95, car: 110 };                 // metros simulados por segundo
const MAJOR = ['primary', 'secondary', 'trunk', 'tertiary'];

export function meters(a: P, b: P) {
  const R = 6371000, r = Math.PI / 180;
  const x = (b[0] - a[0]) * r * Math.cos(((a[1] + b[1]) / 2) * r), y = (b[1] - a[1]) * r;
  return Math.hypot(x, y) * R;
}
const key = (c: number[]) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`;

/** Grafo das ruas (das classes pedidas) dentro de uma caixa, costurado nas bordas das tiles */
export function streetGraph(m: Pick<MlMap, 'querySourceFeatures'>, classes: string[], c: P, half: P) {
  const feats = m.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation', filter: ['in', ['get', 'class'], ['literal', classes]] });
  const g = emptyGraph();
  for (const f of feats) {
    const geom = f.geometry;
    const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
    for (const l of lines) for (let i = 1; i < l.length; i++) link(g, key(l[i - 1]), [l[i - 1][0], l[i - 1][1]], key(l[i]), [l[i][0], l[i][1]]);
  }
  const box = (k: number) => (p: P) => Math.abs(p[0] - c[0]) <= half[0] * k && Math.abs(p[1] - c[1]) <= half[1] * k;
  // trechos que passam perto da caixa (um trecho longo pode ter as duas pontas fora dela)
  const near = emptyGraph();
  const [w, s, e, n] = [c[0] - half[0] * 1.4, c[1] - half[1] * 1.4, c[0] + half[0] * 1.4, c[1] + half[1] * 1.4];
  for (const [a, ns] of g.adj) for (const b of ns) {
    const A = g.pos.get(a)!, B = g.pos.get(b)!;
    if (Math.max(A[0], B[0]) < w || Math.min(A[0], B[0]) > e || Math.max(A[1], B[1]) < s || Math.min(A[1], B[1]) > n) continue;
    link(near, a, A, b, B);
  }
  healSeams(near, meters);
  splitCrossings(near);
  // corta os trechos longos em pedaços para a caixa não perder ruas que só passam por ela
  densify(near, 25);
  return clip(near, box(1));
}

/** Põe pontos a cada `step` metros nos trechos longos */
function densify(g: ReturnType<typeof emptyGraph>, step: number) {
  const edges: [string, string][] = [];
  for (const [a, ns] of g.adj) for (const b of ns) if (a < b) edges.push([a, b]);
  for (const [a, b] of edges) {
    const A = g.pos.get(a)!, B = g.pos.get(b)!, n = Math.floor(meters(A, B) / step);
    if (n < 2) continue;
    g.adj.get(a)!.delete(b); g.adj.get(b)!.delete(a);
    let prev = a;
    for (let i = 1; i < n; i++) {
      const k = `${a}~${b}~${i}`, p: P = [A[0] + ((B[0] - A[0]) * i) / n, A[1] + ((B[1] - A[1]) * i) / n];
      link(g, prev, g.pos.get(prev)!, k, p); prev = k;
    }
    link(g, prev, g.pos.get(prev)!, b, B);
  }
}

function nearest(g: ReturnType<typeof emptyGraph>, to: P, minDegree = 1) {
  let best = '', d = Infinity;
  for (const [k, ns] of g.adj) { const e = meters(g.pos.get(k)!, to); if (ns.size >= minDegree && e < d) { d = e; best = k; } }
  return best;
}

/** A Ana varre o bairro em zigue-zague: uma rua na ida, a paralela seguinte na volta */
export function anaStory(): Story {
  return pathStory(ANA_ROUTE, meters);
}

/** O carro de som segue reto pelas avenidas, a partir do lado do Pontal */
export function carStory(m: Pick<MlMap, 'querySourceFeatures'>, phone = false): Story | null {
  const c: P = [(VIEW[0][0] + VIEW[1][0]) / 2, (VIEW[0][1] + VIEW[1][1]) / 2];
  const g = streetGraph(m, MAJOR, c, [(VIEW[1][0] - VIEW[0][0]) / 2, (VIEW[1][1] - VIEW[0][1]) / 2]);
  if (g.adj.size < 6) return null;
  return coverageWalk(g, meters, nearest(g, phone ? CAR_FROM_PHONE : CAR_FROM), { maxMeters: phone ? 1100 : 3000, rnd: () => 0 });
}

/** Recolore o estilo escuro do OpenFreeMap como no desenho: terra grafite, mar quase preto, ruas cinza; sem ícones de terceiros */
export function rastroLook(m: MlMap) {
  const set = (id: string, prop: string, v: unknown) => { try { m.setPaintProperty(id, prop, v); } catch { /* camada sem a propriedade */ } };
  for (const l of m.getStyle().layers ?? []) {
    const id = l.id.toLowerCase();
    if (l.type === 'background') set(l.id, 'background-color', '#232322');
    else if (l.type === 'fill') {
      if (/water|ocean|sea/.test(id)) set(l.id, 'fill-color', '#141414');
      else if (/park|wood|forest|grass|landcover|green/.test(id)) { set(l.id, 'fill-color', '#1F201E'); set(l.id, 'fill-opacity', 1); }
      else if (/building/.test(id)) { set(l.id, 'fill-color', '#2A2A28'); set(l.id, 'fill-outline-color', '#30302D'); }
      else set(l.id, 'fill-color', '#232322');
    } else if (l.type === 'fill-extrusion') m.setLayoutProperty(l.id, 'visibility', 'none');
    else if (l.type === 'line') {
      if (/water|river|stream/.test(id)) set(l.id, 'line-color', '#141414');
      else if (/boundary|admin/.test(id)) set(l.id, 'line-opacity', 0.2);
      else if (/motorway|trunk|primary|secondary/.test(id)) set(l.id, 'line-color', '#3E3E3B');
      else set(l.id, 'line-color', '#333331');
    } else if (l.type === 'symbol') {
      if ((l.layout as any)?.['icon-image']) m.setLayoutProperty(l.id, 'visibility', 'none');
      set(l.id, 'text-color', /water|ocean|sea/.test(id) ? '#3E3E3B' : '#6E6E69');
      set(l.id, 'text-halo-color', '#1A1A19');
    }
  }
}

const line = (coords: P[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } });

type Actor = { story: Story; speed: number; source: string; pill: maplibregl.Marker };

export default function LoginMap({ onReady, onFail, styleUrl = STYLE }: { onReady?: () => void; onFail?: () => void; styleUrl?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, alive = true, timer: ReturnType<typeof setTimeout> | undefined, tries = 0;
    let m: MlMap;
    try {
      m = new maplibregl.Map({ container: el.current, style: styleUrl, bounds: VIEW, interactive: false, attributionControl: { compact: true }, fadeDuration: 0 });
    } catch { onFail?.(); return; } // sem WebGL: fica a ilustração
    const markers: maplibregl.Marker[] = [];
    const add = (mk: maplibregl.Marker) => { markers.push(mk); return mk.addTo(m); };

    const run = (actors: Actor[]) => {
      const t0 = performance.now();
      const frame = (now: number) => {
        if (!alive) return;
        let busy = false;
        for (const a of actors) {
          const len = a.story.cum[a.story.cum.length - 1];
          const d = still ? len : Math.min(len, ((now - t0) / 1000) * a.speed);
          if (d < len) busy = true;
          const s = at(a.story, d);
          (m.getSource(a.source) as GeoJSONSource).setData(line(s.trail));
          a.pill.setLngLat(s.head);
          keepInside(m, a.pill, s.head);
        }
        if (still) return;
        if (busy) { raf = requestAnimationFrame(frame); return; }
        timer = setTimeout(() => alive && run(actors), 3000); // todos chegaram: pausa e recomeça
      };
      raf = requestAnimationFrame(frame);
    };

    /** a etiqueta não pode sair da tela (no celular o carro chega na borda): desliza só a etiqueta, a ponta fica no lugar */
    const keepInside = (map: maplibregl.Map, pill: maplibregl.Marker, at: P) => {
      const row = pill.getElement().querySelector<HTMLElement>('[data-label]');
      if (!row) return;
      const x = map.project(at).x, half = row.offsetWidth / 2, w = map.getContainer().clientWidth, gap = 8;
      const dx = Math.min(0, w - gap - (x + half)) || Math.max(0, gap - (x - half));
      row.style.transform = dx ? `translateX(${dx}px)` : '';
    };

    const start = () => {
      const ana = anaStory(), car = carStory(m, m.getContainer().clientWidth < 1024);
      if (!car && ++tries < 8) { timer = setTimeout(() => alive && start(), 1200); return; } // ruas ainda carregando
      const actors: Actor[] = [];
      for (const [story, who, speed, source] of [[ana, ANA, SPEED.ana, 'trail-ana'], [car, CAR, SPEED.car, 'trail-car']] as const) {
        if (!story) continue;
        add(new maplibregl.Marker({ element: startMarker(), anchor: 'left', offset: [-12, 0] }).setLngLat(story.path[0]));
        actors.push({ story, speed, source, pill: add(new maplibregl.Marker({ element: walkerPill(who), anchor: 'bottom', offset: [0, 6] }).setLngLat(story.path[0])) });
      }
      setShown(true); onReady?.();
      run(actors);
    };

    m.on('load', () => {
      rastroLook(m);
      for (const id of ['trail-car', 'trail-ana']) {
        m.addSource(id, { type: 'geojson', data: line([]) });
        m.addLayer({ id: `${id}-glow`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#F6D35C', 'line-width': 16, 'line-opacity': 0.15, 'line-blur': 6 } });
        m.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#F6D35C', 'line-width': 6 } });
      }
      add(new maplibregl.Marker({ element: storePin(), anchor: 'bottom' }).setLngLat(STORE));
      // no celular o cartão fica embaixo: sobe um pouco o enquadramento para a orla aparecer acima dele
      const h = el.current?.clientHeight ?? 800, w = el.current?.clientWidth ?? 1200;
      if (w >= 1024) m.fitBounds(VIEW, { padding: { top: 110, bottom: 20, left: 20, right: 20 }, duration: 0 });
      else m.fitBounds(VIEW_PHONE, { padding: { top: 130, bottom: h * 0.47, left: 10, right: 10 }, duration: 0 });
      m.once('idle', () => alive && start());
    });

    return () => { alive = false; cancelAnimationFrame(raf); if (timer) clearTimeout(timer); markers.forEach((mk) => mk.remove()); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // estilo em linha: o CSS do MapLibre põe position:relative no contêiner, e sem isso o mapa fica com altura 0
  return <div ref={el} className={`transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`} style={{ position: 'absolute', inset: 0 }} aria-hidden="true" />;
}
