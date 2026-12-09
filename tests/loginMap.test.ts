import { describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => ({ default: {} }));
const { walkStreets } = await import('../src/pages/auth/LoginMap');

/** Quadras de ~110 m: ruas horizontais e verticais, cada uma uma linha só (como nas tiles) */
function gridMap(n = 12, step = 0.001) {
  const lng0 = -43.57, lat0 = -22.91;
  const feats: any[] = [];
  for (let i = 0; i <= n; i++) {
    const h = [], v = [];
    for (let j = 0; j <= n; j++) { h.push([lng0 + j * step, lat0 + i * step]); v.push([lng0 + i * step, lat0 + j * step]); }
    feats.push({ geometry: { type: 'LineString', coordinates: h }, properties: { class: 'minor' } });
    feats.push({ geometry: { type: 'LineString', coordinates: v }, properties: { class: 'minor' } });
  }
  return { querySourceFeatures: () => feats } as any;
}

describe('percurso simulado do login', () => {
  it('anda só por ruas do mapa, sem pular entre pontos', () => {
    const path = walkStreets(gridMap(), [-43.564, -22.904])!;
    expect(path).not.toBeNull();
    expect(path.length).toBeGreaterThan(8);
    for (let i = 1; i < path.length; i++) {
      const dx = Math.abs(path[i][0] - path[i - 1][0]), dy = Math.abs(path[i][1] - path[i - 1][1]);
      // cada passo segue uma rua (horizontal ou vertical) e liga pontos vizinhos
      expect(Math.min(dx, dy)).toBeLessThan(1e-9);
      expect(Math.max(dx, dy)).toBeLessThan(0.0011);
    }
  });

  it('sem ruas suficientes, devolve null (fica a ilustração)', () => {
    expect(walkStreets({ querySourceFeatures: () => [] } as any, [-43.56, -22.9])).toBeNull();
  });
});
