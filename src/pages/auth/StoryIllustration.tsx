import { useEffect, useMemo, useState } from 'react';
import { ANA, at, CAR, coverageWalk, emptyGraph, link, P, Story } from './fieldStory';

/**
 * Ilustração animada (sem dados) enquanto o mapa real carrega, ou se ele não carregar: a mesma cena do
 * mapa ao vivo, desenhada. Bairro em cima, mar embaixo à direita, a Ana panfletando pelas ruas e o carro
 * de som na avenida da praia, com a loja e os pontos onde cada percurso começou.
 */
const W = 1600, H = 1000, COLS = 34, ROWS = 22;
const M_PER_UNIT = 2;                  // 1 unidade do desenho ≈ 2 metros
const SPEED = { ana: 45, car: 110 };   // metros simulados por segundo (iguais ao mapa ao vivo)
const coast = (x: number) => 760 - 0.36 * x + 18 * Math.sin(x / 210); // linha da praia: terra acima, mar abaixo
const avenue = (x: number) => coast(x) - 26;

// onde a Ana panfleta e onde fica a loja: no computador à esquerda; no celular no meio (o cartão cobre o resto)
const SIDE = { ana: { x0: 180, y0: 170, x1: 640, y1: 470 }, store: [760, 380] as P, car: [140, 1180] as [number, number] };
const TOP = { ana: { x0: 600, y0: 190, x1: 900, y1: 380 }, store: [930, 300] as P, car: [560, 1060] as [number, number] };

function build(L: typeof SIDE) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const xs = Array.from({ length: COLS + 1 }, (_, i) => i * (W / COLS) + (rnd() - 0.5) * 16);
  const ys = Array.from({ length: ROWS + 1 }, (_, j) => j * (H / ROWS) + (rnd() - 0.5) * 14);
  const pt = (i: number, j: number): P => [xs[i] + j * 2.2, ys[j] + i * 1.1];
  const streets: string[] = [];
  for (let j = 0; j <= ROWS; j++) streets.push(`M${pt(0, j).join(' ')} L${pt(COLS, j).join(' ')}`);
  for (let i = 0; i <= COLS; i++) streets.push(`M${pt(i, 0).join(' ')} L${pt(i, ROWS).join(' ')}`);
  const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]) * M_PER_UNIT;

  // ruas da Ana: a grade dentro da área dela (e em terra)
  const A = L.ana;
  const inside = (p: P) => p[0] >= A.x0 && p[0] <= A.x1 && p[1] >= A.y0 && p[1] <= A.y1 && p[1] < coast(p[0]) - 40;
  const g = emptyGraph();
  for (let i = 0; i <= COLS; i++) for (let j = 0; j <= ROWS; j++) {
    const a = pt(i, j);
    if (!inside(a)) continue;
    if (i < COLS && inside(pt(i + 1, j))) link(g, `${i},${j}`, a, `${i + 1},${j}`, pt(i + 1, j));
    if (j < ROWS && inside(pt(i, j + 1))) link(g, `${i},${j}`, a, `${i},${j + 1}`, pt(i, j + 1));
  }
  const corner = [...g.pos.keys()].sort((a, b) => g.pos.get(a)![0] + g.pos.get(a)![1] - (g.pos.get(b)![0] + g.pos.get(b)![1]))[0];
  const ana = coverageWalk(g, dist, corner, { rnd, maxMeters: 4500 })!;

  // carro de som: a avenida da praia, de um ponto a outro
  const cg = emptyGraph();
  const [cx0, cx1] = L.car;
  for (let x = cx0; x < cx1; x += 20) link(cg, `${x}`, [x, avenue(x)], `${x + 20}`, [x + 20, avenue(x + 20)]);
  const car = coverageWalk(cg, dist, `${cx0}`, { rnd: () => 0 })!;

  const land = `M-20 -20 H${W + 20} V${coast(W + 20)} ${Array.from({ length: 50 }, (_, k) => { const x = W + 20 - k * ((W + 40) / 49); return `L${x.toFixed(1)} ${coast(x).toFixed(1)}`; }).join(' ')} Z`;
  const ave = `M${Array.from({ length: 50 }, (_, k) => { const x = -20 + k * ((W + 40) / 49); return `${x.toFixed(1)} ${avenue(x).toFixed(1)}`; }).join(' L')}`;
  return { streets, land, ave, ana, car };
}

function Pill({ p, who }: { p: P; who: { name: string; status: string; kind: 'person' | 'car' } }) {
  const label = `${who.name}: ${who.status}`;
  const w = 40 + label.length * 8.2;
  return (
    <g transform={`translate(${p[0]} ${p[1]})`}>
      <circle r="16" fill="#F6D35C" fillOpacity=".2" />
      <circle r="6" fill="#F6D35C" stroke="#0B0B0A" strokeWidth="3" />
      <path d="M0 -7 V-16" stroke="#F6D35C" strokeWidth="2" />
      <g transform="translate(-18 -50)">
        <rect x="8" y="5" width={w} height="24" rx="12" fill="#F6D35C" />
        <text x="44" y="22" fill="#151514" fontSize="13" fontWeight="700" fontFamily="Poppins, system-ui, sans-serif">{label}</text>
        <circle cx="17" cy="17" r="17" fill="#F6D35C" stroke="#0B0B0A" strokeWidth="3" />
        {who.kind === 'car'
          ? <g transform="translate(5 5)" fill="none" stroke="#151514" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 16H3v-4l2-5h11l3 5h2v4h-2" /><circle cx="7.5" cy="16.5" r="2" /><circle cx="16.5" cy="16.5" r="2" /><path d="M9.5 16.5h5M5 12h14" /></g>
          : <g transform="translate(5 5)" fill="#151514"><circle cx="12" cy="9" r="4.4" /><path d="M3.5 22c1.2-4.8 4.6-6.8 8.5-6.8s7.3 2 8.5 6.8" /></g>}
      </g>
    </g>
  );
}

function Start({ p }: { p: P }) {
  return (
    <g transform={`translate(${p[0] - 12} ${p[1] - 12})`}>
      <rect x="10" y="3" width="128" height="18" rx="9" fill="#F6D35C" />
      <text x="30" y="16" fill="#151514" fontSize="11" fontWeight="700" fontFamily="Poppins, system-ui, sans-serif">Percurso iniciado</text>
      <circle cx="12" cy="12" r="12" fill="#F6D35C" stroke="#0B0B0A" strokeWidth="2" />
      <path d="M9 7l8 5-8 5z" fill="#151514" />
    </g>
  );
}

const pts = (s: P[]) => s.map((p) => p.join(',')).join(' ');

export default function StoryIllustration({ running }: { running: boolean }) {
  const [wide] = useState(() => window.matchMedia?.('(min-width: 1024px)').matches ?? true);
  const L = wide ? SIDE : TOP;
  const { streets, land, ave, ana, car } = useMemo(() => build(L), [L]);
  const lens = { ana: ana.cum[ana.cum.length - 1], car: car.cum[car.cum.length - 1] };
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(() => (still ? 1e9 : 0));

  useEffect(() => {
    if (!running || still) return;
    let raf = 0, t0 = performance.now(), last = 0;
    const end = Math.max(lens.ana / SPEED.ana, lens.car / SPEED.car) + 3; // todos chegam, pausa e recomeça
    const tick = (now: number) => {
      let s = (now - t0) / 1000;
      if (s > end) { t0 = now; s = 0; }
      if (now - last > 33) { last = now; setT(s); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, still, lens.ana, lens.car]);

  const a = at(ana, Math.min(lens.ana, t * SPEED.ana));
  const c = at(car, Math.min(lens.car, t * SPEED.car));
  const trail = (x: ReturnType<typeof at>) => (
    <>
      <polyline points={pts(x.trail)} stroke="#F6D35C" strokeOpacity=".15" strokeWidth="18" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <polyline points={pts(x.trail)} stroke="#F6D35C" strokeWidth="7" fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </>
  );
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><clipPath id="rs-land"><path d={land} /></clipPath></defs>
      <rect width={W} height={H} fill="#141414" />
      <path d={land} fill="#232322" />
      <g clipPath="url(#rs-land)">
        <g stroke="#333331" strokeWidth="3" fill="none">{streets.map((p, k) => <path key={k} d={p} />)}</g>
        <path d={ave} stroke="#3E3E3B" strokeWidth="9" fill="none" />
      </g>
      <text x={wide ? 470 : 640} y={wide ? 120 : 165} fill="#6E6E69" fontSize={wide ? 24 : 20} fontWeight="500" letterSpacing="1" fontFamily="Poppins, system-ui, sans-serif">RECREIO DOS BANDEIRANTES</text>
      {trail(c)}
      {trail(a)}
      <Start p={car.path[0]} />
      <Start p={ana.path[0]} />
      {/* loja */}
      <g transform={`translate(${L.store[0]} ${L.store[1]})`}>
        <path d="M-8 -6 L0 6 L8 -6Z" fill="#F6D35C" />
        <circle cy="-22" r="18" fill="#F6D35C" />
        <g transform="translate(-10 -32) scale(.85)" fill="none" stroke="#151514" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l1.5-5h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M9 20v-6h6v6" /></g>
      </g>
      <Pill p={c.head} who={CAR} />
      <Pill p={a.head} who={ANA} />
    </svg>
  );
}
