/**
 * Dentro ou fora da área da campanha (mesma regra do app Android): só conta como "fora" a mais de `margin`
 * metros da borda, em 2 leituras seguidas, porque o GPS erra alguns metros.
 */
type Ring = [number, number][];

function polygonsOf(g: any): Ring[][] {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

/** Distância (m) até a borda e se o ponto está dentro */
export function areaPosition(geometry: any, lng: number, lat: number): { inside: boolean; edgeM: number } {
  const k = Math.cos((lat * Math.PI) / 180) * 111_320, m = 110_540;
  let inside = false, edge = Infinity;
  for (const poly of polygonsOf(geometry)) {
    let inPoly = false;
    poly.forEach((ring, r) => {
      let inRing = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inRing = !inRing;
        const ax = (xj - lng) * k, ay = (yj - lat) * m, bx = (xi - lng) * k, by = (yi - lat) * m;
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        const u = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        edge = Math.min(edge, Math.hypot(ax + u * dx, ay + u * dy));
      }
      if (r === 0) inPoly = inRing; else if (inRing) inPoly = false;
    });
    if (inPoly) inside = true;
  }
  return { inside, edgeM: edge };
}

export class AreaGuard {
  private outStreak = 0;
  private inStreak = 0;
  outside: boolean | null = null;
  constructor(private geometry: any, private margin = 30) {}
  /** +1 acabou de sair, -1 acabou de voltar, 0 nada mudou */
  update(lng: number, lat: number): number {
    const { inside, edgeM } = areaPosition(this.geometry, lng, lat);
    if (!inside && edgeM > this.margin) { this.outStreak++; this.inStreak = 0; } else { this.inStreak++; this.outStreak = 0; }
    if (this.outStreak >= 2 && this.outside !== true) { this.outside = true; return 1; }
    if (this.inStreak >= 2 && this.outside !== false) { const first = this.outside === null; this.outside = false; return first ? 0 : -1; }
    return 0;
  }
}
