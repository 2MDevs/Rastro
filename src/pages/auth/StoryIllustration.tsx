import { useEffect, useMemo, useState } from 'react';
import { at, coverageWalk, emptyGraph, link, P, WALKER } from './fieldStory';

/**
 * Ilustração animada (sem dados) enquanto o mapa real carrega, ou se ele não carregar:
 * a mesma história do mapa ao vivo, num bairro desenhado. A panfleteira anda e a cobertura sobe.
 */
const W = 1600, H = 1000, COLS = 34, ROWS = 24;
const M_PER_UNIT = 2;   // 1 unidade do desenho ≈ 2 metros
const SPEED = 60;       // metros simulados por segundo (igual ao mapa ao vivo)
// território: à direita do cartão no computador; acima do cartão no celular
const AREA_SIDE = { x0: 830, y0: 230, x1: 1270, y1: 560 };
const AREA_TOP = { x0: 610, y0: 180, x1: 990, y1: 425 };

function build(AREA: typeof AREA_SIDE) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const xs = Array.from({ length: COLS + 1 }, (_, i) => i * (W / COLS) + (rnd() - 0.5) * 14);
  const ys = Array.from({ length: ROWS + 1 }, (_, j) => j * (H / ROWS) + (rnd() - 0.5) * 12);
  const pt = (i: number, j: number): P => [xs[i] + j * 1.6, ys[j] + i * 0.9];
  const streets: string[] = [];
  for (let j = 0; j <= ROWS; j++) streets.push(`M${pt(0, j).join(' ')} L${pt(COLS, j).join(' ')}`);
  for (let i = 0; i <= COLS; i++) streets.push(`M${pt(i, 0).join(' ')} L${pt(i, ROWS).join(' ')}`);
  const inside = (p: P) => p[0] >= AREA.x0 && p[0] <= AREA.x1 && p[1] >= AREA.y0 && p[1] <= AREA.y1;
  const g = emptyGraph();
  for (let i = 0; i <= COLS; i++) for (let j = 0; j <= ROWS; j++) {
    const a = pt(i, j);
    if (!inside(a)) continue;
    if (i < COLS && inside(pt(i + 1, j))) link(g, `${i},${j}`, a, `${i + 1},${j}`, pt(i + 1, j));
    if (j < ROWS && inside(pt(i, j + 1))) link(g, `${i},${j}`, a, `${i},${j + 1}`, pt(i, j + 1));
  }
  // começa no meio da borda de baixo (longe dos cantos, a etiqueta não sai da tela no celular)
  const goal: P = [(AREA.x0 + AREA.x1) / 2, AREA.y1];
  const start = [...g.pos.keys()].sort((a, b) => Math.hypot(g.pos.get(a)![0] - goal[0], g.pos.get(a)![1] - goal[1]) - Math.hypot(g.pos.get(b)![0] - goal[0], g.pos.get(b)![1] - goal[1]))[0];
  const story = coverageWalk(g, (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) * M_PER_UNIT, start, { rnd })!;
  const all = story.edges[story.edges.length - 1].map(([a, b]) => `M${a.join(' ')} L${b.join(' ')}`).join(' ');
  return { streets, story, all, AREA };
}

export default function StoryIllustration({ running, onStats }: { running: boolean; onStats?: (s: { km: number; coverage: number }) => void }) {
  const [wide] = useState(() => window.matchMedia?.('(min-width: 1024px)').matches ?? true);
  const { streets, story, all, AREA } = useMemo(() => build(wide ? AREA_SIDE : AREA_TOP), [wide]);
  const len = story.cum[story.cum.length - 1];
  const [d, setD] = useState(() => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? len : 0));

  useEffect(() => {
    if (!running || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, t0 = performance.now(), last = 0;
    const tick = (now: number) => {
      let dist = ((now - t0) / 1000) * SPEED;
      if (dist > len + SPEED * 3.5) { t0 = now; dist = 0; } // coberto: pausa e recomeça
      if (now - last > 33) { last = now; setD(Math.min(len, dist)); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, len]);

  const s = at(story, d);
  useEffect(() => { if (running) onStats?.({ km: d / 1000, coverage: s.coverage }); }, [d, running]); // eslint-disable-line react-hooks/exhaustive-deps

  const [hx, hy] = s.head;
  const label = `${WALKER.name} · panfletando`;
  const pw = 52 + label.length * 7.6;
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width={W} height={H} fill="#1A1A18" />
      <g stroke="#2A2925" strokeWidth="2" fill="none">{streets.map((p, k) => <path key={k} d={p} />)}</g>
      <g stroke="#34332D" strokeWidth="7" fill="none" strokeLinecap="round">
        <path d="M-40 760 C 400 700, 800 520, 1640 380" /><path d="M520 -40 C 560 300, 470 640, 600 1040" /><path d="M1180 -40 C 1120 400, 1260 700, 1200 1040" />
      </g>
      {/* território planejado */}
      <rect x={AREA.x0 - 8} y={AREA.y0 - 8} width={AREA.x1 - AREA.x0 + 16} height={AREA.y1 - AREA.y0 + 16} fill="#F6D35C" fillOpacity=".06" stroke="#F6D35C" strokeOpacity=".7" strokeWidth="1.5" strokeDasharray="6 6" />
      {/* a loja de onde o território parte */}
      <g transform={`translate(${(AREA.x0 + AREA.x1) / 2} ${(AREA.y0 + AREA.y1) / 2 - 18})`}>
        <rect x="-84" y="-34" width="176" height="30" rx="8" fill="#F4F2EA" />
        <path d="M-60 -24l2-5h16l2 5M-59 -24v10h18v-10M-61 -24h22" stroke="#151514" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <text x="-36" y="-14" fill="#151514" fontSize="13" fontWeight="600" fontFamily="Poppins, system-ui, sans-serif">Loja Copacabana</text>
        <path d="M-7 -4 L0 4 L7 -4Z" fill="#F4F2EA" />
      </g>
      <text x={AREA.x1 + 8} y={wide ? AREA.y0 - 20 : AREA.y1 + 32} textAnchor="end" fill="#F6D35C" fontSize="13" fontWeight="600" letterSpacing="1.5" fontFamily="Poppins, system-ui, sans-serif">TERRITÓRIO · SETOR 3</text>
      {/* ruas a cobrir (tracejado) e o que já foi percorrido (amarelo) */}
      <path d={all} stroke="#F4F2EA" strokeOpacity=".35" strokeWidth="2" strokeDasharray="1.5 6" strokeLinecap="round" fill="none" />
      <polyline points={s.trail.map((p) => p.join(',')).join(' ')} stroke="#F6D35C" strokeOpacity=".18" strokeWidth="14" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <polyline points={s.trail.map((p) => p.join(',')).join(' ')} stroke="#F6D35C" strokeWidth="4" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {/* a panfleteira */}
      <g transform={`translate(${hx} ${hy})`}>
        <circle r="14" fill="#F6D35C" fillOpacity=".22" />
        <circle r="6" fill="#F6D35C" stroke="#0B0B0A" strokeWidth="3" />
        <path d="M0 -7 V-18" stroke="#F6D35C" strokeWidth="2" />
        <g transform={`translate(${-pw / 2} -52)`}>
          <rect width={pw} height="34" rx="17" fill="#F6D35C" />
          <circle cx="17" cy="17" r="13" fill="#151514" />
          <circle cx="17" cy="14" r="4.6" fill={WALKER.color} />
          <path d="M8 26.5c1.4-4.3 4.8-5.8 9-5.8s7.6 1.5 9 5.8" fill={WALKER.color} />
          <text x="37" y="22" fill="#151514" fontSize="14" fontWeight="600" fontFamily="Poppins, system-ui, sans-serif">{label}</text>
        </g>
      </g>
    </svg>
  );
}
