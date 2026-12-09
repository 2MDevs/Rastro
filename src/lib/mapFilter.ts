import { useSyncExternalStore } from 'react';

/**
 * Filtragem do mapa do Painel Matriz: quais lojas e quais camadas aparecem.
 * Fica guardada neste navegador e é compartilhada entre o mapa (ao fundo) e a janela "Filtragem".
 * Atalhos: botões na lateral do mapa que aplicam uma regra salva (ex.: "ocultar lojas, mostrar percursos").
 */
export interface MapFilter {
  /** null = todas as lojas */
  storeIds: string[] | null;
  stores: boolean;   // pontos das lojas
  routes: boolean;   // percursos já feitos (rotas panfletadas)
  streets: boolean;  // ruas anunciadas das campanhas
  areas: boolean;    // territórios
  live: boolean;     // divulgadores em campo agora
}
export interface FilterShortcut { id: string; name: string; rules: MapFilter }

export const DEFAULT_FILTER: MapFilter = { storeIds: null, stores: true, routes: false, streets: false, areas: false, live: true };
export const LAYERS: { key: Exclude<keyof MapFilter, 'storeIds'>; label: string; hint: string }[] = [
  { key: 'stores', label: 'Pontos das lojas', hint: 'Marcador de cada loja no mapa' },
  { key: 'routes', label: 'Percursos feitos', hint: 'Rotas já panfletadas pelos divulgadores no período' },
  { key: 'streets', label: 'Ruas anunciadas', hint: 'Ruas planejadas nas campanhas (pendente, parcial, feita)' },
  { key: 'areas', label: 'Territórios', hint: 'Área de cobertura de cada loja' },
  { key: 'live', label: 'Divulgadores ao vivo', hint: 'Quem está em campo agora' },
];

const KEY = 'rastro-matriz-filtro';
const SKEY = 'rastro-matriz-atalhos';
const subs = new Set<() => void>();
const read = <T,>(k: string, fallback: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? fallback; } catch { return fallback; } };

let state: { filter: MapFilter; shortcuts: FilterShortcut[] } = {
  filter: { ...DEFAULT_FILTER, ...read<Partial<MapFilter>>(KEY, {}) },
  shortcuts: read<FilterShortcut[]>(SKEY, [
    { id: 'lojas', name: 'Só lojas', rules: { ...DEFAULT_FILTER } },
    { id: 'percursos', name: 'Só percursos', rules: { ...DEFAULT_FILTER, stores: false, routes: true, live: false } },
  ]),
};

function emit() {
  try { localStorage.setItem(KEY, JSON.stringify(state.filter)); localStorage.setItem(SKEY, JSON.stringify(state.shortcuts)); } catch { /* sem armazenamento */ }
  subs.forEach((f) => f());
}
export function setFilter(f: Partial<MapFilter>) { state = { ...state, filter: { ...state.filter, ...f } }; emit(); }
export function saveShortcut(name: string, rules: MapFilter) {
  state = { ...state, shortcuts: [...state.shortcuts, { id: `a${Date.now()}`, name: name.trim(), rules: { ...rules } }] }; emit();
}
export function removeShortcut(id: string) { state = { ...state, shortcuts: state.shortcuts.filter((s) => s.id !== id) }; emit(); }
export const sameRules = (a: MapFilter, b: MapFilter) => JSON.stringify({ ...a, storeIds: a.storeIds?.slice().sort() ?? null }) === JSON.stringify({ ...b, storeIds: b.storeIds?.slice().sort() ?? null });

export function useMapFilter() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => state, () => state);
}
