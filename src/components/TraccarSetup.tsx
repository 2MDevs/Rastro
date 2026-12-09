import { useState } from 'react';
import { Copy, KeyRound } from 'lucide-react';
import { useToast } from './toast';
import { Button, Modal } from './ui';

/** Endereço que vai no campo "URL do servidor" do Traccar Client */
export const traccarServerUrl = () => `${window.location.origin}/api/gps/osmand`;
export const TRACCAR_IOS = 'https://apps.apple.com/app/traccar-client/id843156974';
export const TRACCAR_ANDROID = 'https://play.google.com/store/apps/details?id=org.traccar.client';

/**
 * Link que abre o Traccar Client já configurado (app 9.6 ou mais novo): servidor, identificador
 * e as configurações recomendadas para panfletagem a pé.
 */
export function traccarConfigLink(identifier: string) {
  const q = new URLSearchParams({
    url: traccarServerUrl(), id: identifier, accuracy: 'highest', distance: '10', interval: '10', angle: '30',
    heartbeat: '60', buffer: 'true', wakelock: 'true', stop_detection: 'true',
  });
  return `org.traccar.client://config?${q.toString()}`;
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  return (
    <div>
      <div className="text-xs text-ink-3">{label}</div>
      <div className="mt-1 flex items-center gap-2">
        <code className="flex-1 min-w-0 break-all rounded-lg bg-panel-2 border border-line px-3 py-2 text-sm font-semibold text-ink">{value}</code>
        <Button variant="ghost" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard?.writeText(value).then(() => toast('ok', 'Copiado.'), () => {})}>Copiar</Button>
      </div>
    </div>
  );
}

/** Mostra o identificador recém-gerado (uma única vez) e os passos de configuração do app */
export function TraccarIdentifierModal({ identifier, onClose }: { identifier: string; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><KeyRound className="size-5" /> Configurar o Traccar Client</span>}
      footer={<Button variant="primary" onClick={onClose}>Já configurei</Button>}>
      <div className="space-y-4 text-sm">
        <ol className="list-decimal pl-5 space-y-1.5 text-ink-2">
          <li>Instale o app gratuito <strong>Traccar Client</strong>: <a className="underline" href={TRACCAR_IOS} target="_blank" rel="noreferrer">iPhone (App Store)</a> ou <a className="underline" href={TRACCAR_ANDROID} target="_blank" rel="noreferrer">Android (Play Store)</a>.</li>
          <li>No app, preencha os dois campos abaixo (copie e cole).</li>
          <li>Precisão: <strong>a mais alta (Highest)</strong>. Distância: <strong>10 m</strong>. Intervalo: <strong>10 s</strong>. Ligue o <strong>armazenamento offline (Offline buffering)</strong>.</li>
          <li>Permita a localização <strong>"Sempre"</strong> e ligue o rastreamento no app.</li>
        </ol>
        <CopyRow label="Identificador do dispositivo" value={identifier} />
        <CopyRow label="URL do servidor" value={traccarServerUrl()} />
        <p className="text-xs text-ink-3">Guarde o identificador: por segurança ele só aparece agora. Se perder, gere um novo (o anterior para de funcionar).
          O RASTRO só grava as posições entre <strong>Iniciar percurso</strong> e <strong>Finalizar percurso</strong>; fora disso o que o app enviar é descartado.</p>
      </div>
    </Modal>
  );
}
