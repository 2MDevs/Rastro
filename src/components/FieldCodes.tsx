import { useState } from 'react';
import { Copy, KeyRound, Link2, Share2, Square, X } from 'lucide-react';
import { ApiError, get, post, qs } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useRealtime } from '../lib/events';
import { relative } from '../lib/format';
import { useToast } from './toast';
import { Badge, Button, Card, Field, Modal, Select, Spinner, useConfirm } from './ui';

const hm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function storeLinkText(storeName: string, link: string, code?: string) {
  return `Panfletagem Hummm! ${storeName}\n\n1. Abra este link no seu celular: ${link}\n`
    + `   Android: instale o app do RASTRO. iPhone: instale o app gratuito Traccar Client.\n`
    + `2. Digite seu nome e o código${code ? `: *${code}*` : ' que a loja passar'}.\n`
    + `3. Ao terminar, toque em "Finalizar percurso".`;
}

async function share(text: string, toast: ReturnType<typeof useToast>) {
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ text }); return; } catch { /* cancelado: cai no WhatsApp */ }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  toast('info', 'Escolha a conversa no WhatsApp e envie.');
}

/**
 * Painel da loja: link da loja e códigos do dia para os divulgadores (sem login).
 * O gerente gera um código para uma campanha ativa, com validade; o divulgador digita nome + código.
 */
export function FieldCodesCard({ storeId }: { storeId: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const data = useLoad((s) => get(`/api/field-codes${qs({ storeId })}`, s), [storeId]);
  const [creating, setCreating] = useState(false);
  const [campaignId, setCampaignId] = useState('');
  const [hours, setHours] = useState(8);
  const [kind, setKind] = useState<'FOOT' | 'SOUND_CAR'>('FOOT');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<any>(null);
  useRealtime('tracking', () => data.reload(true), [storeId]);

  if (!data.data) return <Card title="Divulgadores"><Spinner /></Card>;
  const d = data.data;
  const link = `${window.location.origin}${d.store.linkPath}`;
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast('ok', 'Copiado.'), () => {});

  async function create() {
    setBusy(true);
    try {
      const r = await post('/api/field-codes', { campaignId: campaignId || d.campaigns[0]?.id, hours, promoterKind: kind });
      setCreated(r); setCreating(false); data.reload(true);
    } catch (err) { toast('error', err instanceof ApiError ? err.message : 'Não foi possível gerar o código.'); }
    finally { setBusy(false); }
  }
  async function revoke(c: any) {
    if (!(await confirm.ask('Cancelar código', `Cancelar o código ${c.code}? Quem estiver em percurso com ele é finalizado agora.`, 'Cancelar código', true))) return;
    try { await post(`/api/field-codes/${c.id}/revoke`, {}); toast('ok', 'Código cancelado.'); data.reload(true); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Não foi possível cancelar.'); }
  }
  async function end(p: any) {
    if (!(await confirm.ask('Finalizar percurso', `Finalizar o percurso de ${p.promoterName}? O celular volta para a tela do código.`, 'Finalizar percurso', true))) return;
    try { await post(`/api/field-codes/passes/${p.id}/end`, {}); data.reload(true); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Não foi possível finalizar.'); }
  }

  const open = d.passes.filter((p: any) => p.active);
  const recent = d.passes.filter((p: any) => !p.active).slice(0, 5);

  return (
    <Card title={<span className="flex items-center gap-2"><KeyRound className="size-4 text-accent-ink" /> Divulgadores: link e código</span>} padded={false}
      actions={<Button variant="primary" icon={<KeyRound className="size-4" />} disabled={!d.campaigns.length} onClick={() => { setCampaignId(d.campaigns[0]?.id ?? ''); setCreating(true); }}>Gerar código</Button>}>
      {confirm.element}
      <div className="px-5 py-3 border-b border-line">
        <div className="text-xs text-ink-3 flex items-center gap-1"><Link2 className="size-3.5" /> Link da loja (sempre o mesmo)</div>
        <div className="mt-1 flex items-center gap-2">
          <code className="flex-1 min-w-0 truncate text-sm text-ink">{link}</code>
          <Button variant="ghost" icon={<Copy className="size-4" />} onClick={() => copy(link)}>Copiar</Button>
          <Button variant="ghost" icon={<Share2 className="size-4" />} onClick={() => share(storeLinkText(d.store.name, link), toast)}>Enviar</Button>
        </div>
        {!d.campaigns.length && <div className="text-xs text-warn mt-2">Para gerar código, ative uma campanha desta loja.</div>}
      </div>
      {d.codes.length > 0 && (
        <ul className="divide-y divide-line">
          {d.codes.map((c: any) => (
            <li key={c.id} className="px-5 py-3 flex items-center gap-3">
              <div className="font-semibold tabular tracking-widest text-lg text-ink">{c.code}</div>
              <div className="flex-1 min-w-0 text-xs text-ink-3"><div className="truncate text-ink-2">{c.campaignName}{c.promoterKind === 'SOUND_CAR' ? ' · Carro de som' : ' · A pé'}</div>vale até {hm(c.expiresAt)} · {c.uses} uso(s)</div>
              <Button variant="ghost" icon={<Share2 className="size-4" />} onClick={() => share(storeLinkText(d.store.name, link, c.code), toast)}>Enviar</Button>
              <button aria-label={`Cancelar código ${c.code}`} className="text-ink-3 hover:text-danger" onClick={() => revoke(c)}><X className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="px-5 py-3 border-t border-line">
        <div className="text-xs font-medium text-ink-2 mb-2">Em percurso agora ({open.length})</div>
        {open.length ? (
          <ul className="space-y-2">
            {open.map((p: any) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <div className="flex-1 min-w-0">
                  <div className="text-ink truncate">{p.promoterName} <Badge tone="info" className="ml-1">{p.platform === 'TRACCAR_CLIENT' ? 'iPhone' : 'Android'}</Badge></div>
                  <div className="text-xs text-ink-3 truncate">{p.campaign.name}{p.promoterKind === 'SOUND_CAR' ? ' · carro de som' : ''} · {p.pointsCount} posições · última {p.lastPointReceivedAt ? relative(p.lastPointReceivedAt) : 'nenhuma'}{p.batteryPct != null ? ` · bateria ${Math.round(p.batteryPct)}%` : ''}</div>
                </div>
                <Button variant="ghost" icon={<Square className="size-4" />} onClick={() => end(p)}>Finalizar</Button>
              </li>
            ))}
          </ul>
        ) : <div className="text-xs text-ink-3">Ninguém em percurso.</div>}
        {recent.length > 0 && (
          <div className="mt-3 text-xs text-ink-3 space-y-1">
            {recent.map((p: any) => <div key={p.id}>{p.promoterName} · percurso encerrado {relative(p.endedAt)} — {String(p.endReason ?? 'finalizado').replace(/^O código da loja venceu$/, 'o código venceu').replace(/^./, (c: string) => c.toLowerCase())}</div>)}
          </div>
        )}
      </div>

      <Modal open={creating} onClose={() => setCreating(false)} title="Gerar código para os divulgadores"
        footer={<><Button variant="ghost" onClick={() => setCreating(false)}>Cancelar</Button><Button variant="primary" loading={busy} onClick={create}>Gerar código</Button></>}>
        <div className="space-y-4">
          <Field label="Campanha" hint="O percurso de quem usar o código entra nesta campanha.">
            <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              {d.campaigns.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Tipo de divulgação" hint="Fica gravado no percurso de quem usar o código.">
            <Select value={kind} onChange={(e) => setKind(e.target.value as any)}>
              <option value="FOOT">A pé, com panfletos</option>
              <option value="SOUND_CAR">Carro de som</option>
            </Select>
          </Field>
          <Field label="Vale por" hint="Quando vence, o percurso é finalizado e o celular volta para a tela do código.">
            <Select value={String(hours)} onChange={(e) => setHours(Number(e.target.value))}>
              {d.hours.map((h: number) => <option key={h} value={h}>{h} hora{h > 1 ? 's' : ''}</option>)}
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal open={!!created} onClose={() => setCreated(null)} title="Código gerado"
        footer={<><Button variant="ghost" onClick={() => setCreated(null)}>Fechar</Button><Button variant="primary" icon={<Share2 className="size-4" />} onClick={() => share(storeLinkText(d.store.name, link, created.code), toast)}>Enviar pelo WhatsApp</Button></>}>
        {created && <div className="space-y-3 text-center">
          <div className="text-4xl font-semibold tabular tracking-[0.3em] text-ink">{created.code}</div>
          <div className="text-sm text-ink-3">{created.campaignName} · {created.promoterKindLabel} · vale até {hm(created.expiresAt)}</div>
          <p className="text-xs text-ink-3">Mande o link da loja e o código para os divulgadores. Cada um digita o próprio nome; o mesmo código serve para a equipe toda.</p>
        </div>}
      </Modal>
    </Card>
  );
}
