import { describe, it, expect } from 'vitest';
import { AreaGuard, areaPosition } from '../src/lib/areaGuard';

const square = { type: 'Polygon', coordinates: [[[-43.185, -22.905], [-43.175, -22.905], [-43.175, -22.895], [-43.185, -22.895], [-43.185, -22.905]]] };

describe('aviso de saída da área', () => {
  it('dentro, perto da borda e fora', () => {
    expect(areaPosition(square, -43.18, -22.9).inside).toBe(true);
    const p = areaPosition(square, -43.1748, -22.9);
    expect(p.inside).toBe(false);
    expect(p.edgeM).toBeLessThan(30);
  });
  it('avisa só depois de 2 leituras fora (fora da margem) e quando volta', () => {
    const g = new AreaGuard(square, 30);
    const seq = [[-43.18, -22.9], [-43.18, -22.9], [-43.1748, -22.9], [-43.170, -22.9], [-43.169, -22.9], [-43.18, -22.9], [-43.18, -22.9]];
    expect(seq.map(([x, y]) => g.update(x, y))).toEqual([0, 0, 0, 0, 1, 0, -1]);
  });
});
