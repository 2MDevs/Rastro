/**
 * "História" do fundo do login: um panfleteiro cobrindo um território, rua por rua.
 * Puro (sem mapa nem React): recebe um grafo de ruas e devolve o percurso e a cobertura ao longo dele.
 * Usado tanto no mapa real (ruas do OpenStreetMap) quanto na ilustração de reserva.
 */
export type P = [number, number];
export type Graph = { pos: Map<string, P>; adj: Map<string, Set<string>> };

/** Panfletos por km na simulação (só para os números do login; não é dado da operação) */
export const FLYERS_PER_KM = 140;

/** Pessoa fictícia: a tela de login é pública, então nada de fotos ou nomes reais da equipe */
export const WALKER = { name: 'Ana', color: '#F6D35C' };

export const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function emptyGraph(): Graph { return { pos: new Map(), adj: new Map() }; }

export function link(g: Graph, ka: string, a: P, kb: string, b: P) {
  if (ka === kb) return;
  g.pos.set(ka, a); g.pos.set(kb, b);
  if (!g.adj.has(ka)) g.adj.set(ka, new Set());
  if (!g.adj.has(kb)) g.adj.set(kb, new Set());
  g.adj.get(ka)!.add(kb); g.adj.get(kb)!.add(ka);
}

/**
 * Costura as ruas cortadas nas bordas das tiles do mapa: a ponta solta de um pedaço cai sobre o meio
 * de outro pedaço da mesma rua (ou a poucos metros dele). Liga a ponta solta a esse trecho.
 */
export function healSeams(g: Graph, dist: (a: P, b: P) => number, tol = 4) {
  const loose = [...g.adj].filter(([, ns]) => ns.size === 1).map(([k]) => k);
  for (const d of loose) {
    const p = g.pos.get(d)!;
    let best: { a: string; b: string; t: number; e: number } | null = null;
    for (const [a, ns] of g.adj) for (const b of ns) {
      if (a >= b || a === d || b === d) continue;
      const A = g.pos.get(a)!, B = g.pos.get(b)!;
      const vx = B[0] - A[0], vy = B[1] - A[1], L = vx * vx + vy * vy || 1e-18;
      const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * vx + (p[1] - A[1]) * vy) / L));
      const e = dist(p, [A[0] + vx * t, A[1] + vy * t]);
      if (e <= tol && (!best || e < best.e)) best = { a, b, t, e };
    }
    if (!best) continue;
    if (best.t <= 0.001) link(g, d, p, best.a, g.pos.get(best.a)!);
    else if (best.t >= 0.999) link(g, d, p, best.b, g.pos.get(best.b)!);
    else {
      g.adj.get(best.a)!.delete(best.b); g.adj.get(best.b)!.delete(best.a);
      link(g, best.a, g.pos.get(best.a)!, d, p); link(g, d, p, best.b, g.pos.get(best.b)!);
    }
  }
}

/** Só as ruas com as duas pontas dentro do território */
export function clip(g: Graph, inside: (p: P) => boolean): Graph {
  const out = emptyGraph();
  for (const [k, ns] of g.adj) {
    const a = g.pos.get(k)!;
    if (!inside(a)) continue;
    for (const n of ns) { const b = g.pos.get(n)!; if (inside(b)) link(out, k, a, n, b); }
  }
  return out;
}

export type Story = {
  path: P[];
  cum: number[];        // distância acumulada até cada ponto do caminho
  covered: number[];    // comprimento de ruas diferentes já cobertas ao chegar em cada ponto
  total: number;        // comprimento de todas as ruas do território
  edges: [P, P][][];    // ruas cobertas até cada ponto (para desenhar a cobertura)
};

/**
 * Percurso de cobertura: anda preferindo ruas ainda não cobertas e seguindo reto; quando não há
 * rua nova por perto, vai pelo caminho mais curto até a rua nova mais próxima (como um panfleteiro faria).
 */
export function coverageWalk(g: Graph, dist: (a: P, b: P) => number, start: string, opts: { maxSteps?: number; rnd?: () => number } = {}): Story | null {
  const rnd = opts.rnd ?? Math.random;
  if (!g.adj.has(start)) return null;
  const total = [...g.adj].reduce((t, [k, ns]) => t + [...ns].reduce((s, n) => s + (k < n ? dist(g.pos.get(k)!, g.pos.get(n)!) : 0), 0), 0);
  if (total <= 0) return null;
  const used = new Set<string>();
  const heading = (a: P, b: P) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const keys: string[] = [start];
  let cur = start, prev = '';
  const nearestNew = (from: string): string[] | null => {
    const seen = new Map<string, string>([[from, '']]);
    const q = [from];
    while (q.length) {
      const k = q.shift()!;
      for (const n of g.adj.get(k)!) {
        if (!used.has(edgeKey(k, n))) {
          const route = [k]; let c = k;
          while (seen.get(c)) { c = seen.get(c)!; route.unshift(c); }
          return [...route.slice(1), n];
        }
        if (!seen.has(n)) { seen.set(n, k); q.push(n); }
      }
    }
    return null;
  };
  for (let step = 0; step < (opts.maxSteps ?? 4000); step++) {
    const here = g.pos.get(cur)!;
    const fresh = [...g.adj.get(cur)!].filter((n) => !used.has(edgeKey(cur, n)));
    let hop: string[];
    if (fresh.length) {
      const dir = prev ? heading(g.pos.get(prev)!, here) : rnd() * Math.PI * 2;
      const pick = fresh.map((n) => ({ n, s: Math.abs(((heading(here, g.pos.get(n)!) - dir + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) + rnd() * 0.8 }))
        .sort((a, b) => a.s - b.s)[0].n;
      hop = [pick];
    } else {
      const r = nearestNew(cur);
      if (!r) break; // território todo coberto
      hop = r;
    }
    for (const n of hop) { used.add(edgeKey(cur, n)); keys.push(n); prev = cur; cur = n; }
  }
  // distâncias e cobertura ao longo do caminho
  const path = keys.map((k) => g.pos.get(k)!);
  const cum = [0], covered = [0], edges: [P, P][][] = [[]];
  const seen = new Set<string>();
  let cov = 0;
  const done: [P, P][] = [];
  for (let i = 1; i < keys.length; i++) {
    const d = dist(path[i - 1], path[i]);
    cum.push(cum[i - 1] + d);
    const e = edgeKey(keys[i - 1], keys[i]);
    if (!seen.has(e)) { seen.add(e); cov += d; done.push([path[i - 1], path[i]]); }
    covered.push(cov);
    edges.push(done.slice());
  }
  return { path, cum, covered, total, edges };
}

/** Onde o panfleteiro está depois de andar d (e quanto já cobriu) */
export function at(s: Story, d: number) {
  let i = 1;
  while (i < s.cum.length - 1 && s.cum[i] < d) i++;
  const t = Math.max(0, Math.min(1, (d - s.cum[i - 1]) / (s.cum[i] - s.cum[i - 1] || 1)));
  const a = s.path[i - 1], b = s.path[i] ?? a;
  const head: P = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return {
    head,
    trail: [...s.path.slice(0, i), head] as P[],
    edges: s.edges[i - 1],
    partial: [a, head] as [P, P],
    coverage: Math.min(1, (s.covered[i - 1] + (s.covered[i] - s.covered[i - 1]) * t) / s.total),
  };
}
