import { FormEvent, useMemo, useState } from 'react';
import { Trash2, Zap, Search, RotateCcw } from 'lucide-react';
import { useStores } from '../components/filters';
import { Button, Card, Input, PageHeader, Toggle, cx } from '../components/ui';
import { DEFAULT_FILTER, LAYERS, MapFilter, removeShortcut, sameRules, saveShortcut, setFilter, useMapFilter } from '../lib/mapFilter';

/** Resumo de uma regra em palavras: "Todas as lojas · lojas ocultas · percursos" */
export function describeRules(r: MapFilter, storeCount?: number) {
  const parts = [r.storeIds === null ? 'Todas as lojas' : `${r.storeIds.length}${storeCount ? ` de ${storeCount}` : ''} loja(s)`];
  for (const l of LAYERS) if (r[l.key] !== DEFAULT_FILTER[l.key] || l.key === 'stores') parts.push(`${r[l.key] ? 'mostrar' : 'ocultar'} ${l.label.toLowerCase()}`);
  return parts.join(' · ');
}

/**
 * Filtragem do mapa do Painel Matriz: escolhe as lojas e as camadas do mapa (vale na hora)
 * e cria atalhos, que viram botões na lateral do mapa.
 */
export default function MapFilterSettings() {
  const { filter, shortcuts } = useMapFilter();
  const { stores } = useStores();
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return stores.filter((s) => !t || s.name.toLowerCase().includes(t) || s.code.toLowerCase().includes(t));
  }, [stores, q]);
  const chosen = new Set(filter.storeIds ?? []);
  const toggleStore = (id: string) => {
    const next = chosen.has(id) ? [...chosen].filter((x) => x !== id) : [...chosen, id];
    setFilter({ storeIds: next });
  };
  const add = (e: FormEvent) => { e.preventDefault(); if (name.trim()) { saveShortcut(name, filter); setName(''); } };

  return (
    <div>
      <PageHeader title="Filtragem do mapa" subtitle="O que aparece no mapa do Painel Matriz. As mudanças valem na hora."
        actions={<Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setFilter(DEFAULT_FILTER)}>Voltar ao padrão</Button>} />
      <div className="grid lg:grid-cols-[1fr_1fr] gap-5">
        <Card title="Lojas">
          <div className="flex gap-1 mb-3">
            {[['Todas as lojas', true], ['Escolher lojas', false]].map(([label, all]) => {
              const on = (filter.storeIds === null) === all;
              return <button key={String(label)} type="button" onClick={() => setFilter({ storeIds: all ? null : filter.storeIds ?? [] })}
                className={cx('flex-1 h-9 rounded-lg text-sm', on ? 'bg-amarelo text-grafite font-semibold' : 'bg-panel-2 text-ink-2 hover:text-ink')}>{label as string}</button>;
            })}
          </div>
          {filter.storeIds !== null && (
            <>
              <div className="relative mb-2">
                <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar loja" className="pl-9" />
              </div>
              <div className="flex items-center justify-between text-xs text-ink-3 mb-1 px-1">
                <span>{chosen.size} de {stores.length} selecionada(s)</span>
                <span className="flex gap-3">
                  <button type="button" className="hover:text-ink" onClick={() => setFilter({ storeIds: [...new Set([...chosen, ...list.map((s) => s.id)])] })}>Marcar {q ? 'as da busca' : 'todas'}</button>
                  <button type="button" className="hover:text-ink" onClick={() => setFilter({ storeIds: [] })}>Limpar</button>
                </span>
              </div>
              <ul className="max-h-72 overflow-y-auto scroll-thin rounded-xl border border-line divide-y divide-line">
                {list.map((s) => (
                  <li key={s.id}>
                    <label className="flex items-center gap-3 px-3 h-10 text-sm cursor-pointer hover:bg-panel-2">
                      <input type="checkbox" checked={chosen.has(s.id)} onChange={() => toggleStore(s.id)} className="size-4 accent-[#F6D35C]" />
                      <span className="flex-1 truncate text-ink">{s.name}</span>
                      <span className="text-xs text-ink-3">{s.code}</span>
                    </label>
                  </li>
                ))}
                {!list.length && <li className="px-3 py-3 text-xs text-ink-3">Nenhuma loja encontrada.</li>}
              </ul>
            </>
          )}
        </Card>

        <div className="space-y-5">
          <Card title="O que aparece no mapa">
            <ul className="space-y-3">
              {LAYERS.map((l) => (
                <li key={l.key} className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-ink">{l.label}</div>
                    <div className="text-xs text-ink-3">{l.hint}</div>
                  </div>
                  <Toggle checked={filter[l.key]} onChange={(v) => setFilter({ [l.key]: v })} label={l.label} />
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Atalhos na lateral do mapa">
            <p className="text-xs text-ink-3 mb-3">Cada atalho vira um botão no mapa que aplica a regra com um clique. Monte o filtro acima e salve com um nome.</p>
            <form onSubmit={add} className="flex gap-2 mb-3">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do atalho (ex.: Só percursos)" maxLength={24} />
              <Button type="submit" variant="primary" icon={<Zap className="size-4" />} disabled={!name.trim()}>Criar atalho</Button>
            </form>
            {shortcuts.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {shortcuts.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                    <button type="button" onClick={() => setFilter(s.rules)} className="flex-1 min-w-0 text-left">
                      <div className={cx('text-sm font-medium truncate', sameRules(s.rules, filter) ? 'text-accent-ink' : 'text-ink')}>{s.name}{sameRules(s.rules, filter) && ' · em uso'}</div>
                      <div className="text-xs text-ink-3 truncate">{describeRules(s.rules, stores.length)}</div>
                    </button>
                    <button type="button" aria-label={`Excluir atalho ${s.name}`} onClick={() => removeShortcut(s.id)} className="size-8 rounded-lg flex items-center justify-center text-ink-3 hover:text-danger hover:bg-panel-2"><Trash2 className="size-4" /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-ink-3">Nenhum atalho ainda.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
