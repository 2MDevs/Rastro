/** Marcadores do mapa do login (DOM puro, para o MapLibre). Tudo fictício: a tela de login é pública. */

const FONT = 'font-family:Poppins,system-ui,sans-serif';
const YELLOW = '#F6D35C', INK = '#151514';

const PERSON = `<svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="9" r="4.4" fill="${INK}"/><path d="M3.5 22c1.2-4.8 4.6-6.8 8.5-6.8s7.3 2 8.5 6.8" fill="${INK}"/></svg>`;
const CAR = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16H3v-4l2-5h11l3 5h2v4h-2"/><circle cx="7.5" cy="16.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/><path d="M9.5 16.5h5M5 12h14"/></svg>`;
const STORE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9h18"/><path d="M9 20v-6h6v6"/></svg>`;
const PLAY = `<svg width="12" height="12" viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="${INK}"/></svg>`;

function wrap(html: string) {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `pointer-events:none;${FONT}`;
  el.innerHTML = html;
  return el;
}

/** Quem está em campo: ícone redondo + etiqueta amarela; a ponta fica no lugar da pessoa ou do carro */
export function walkerPill(p: { name: string; status: string; kind?: 'person' | 'car' }) {
  const icon = p.kind === 'car' ? CAR : PERSON;
  return wrap(`
    <div style="display:flex;flex-direction:column;align-items:center">
      <div data-label style="display:flex;align-items:center;gap:0;filter:drop-shadow(0 6px 14px rgba(0,0,0,.55))">
        <div style="width:34px;height:34px;border-radius:50%;background:${YELLOW};border:3px solid #0B0B0A;display:grid;place-items:center;position:relative;z-index:1">${icon}</div>
        <div style="margin-left:-12px;padding:4px 12px 4px 18px;border-radius:0 999px 999px 0;background:${YELLOW};color:${INK};font-size:12.5px;font-weight:700;white-space:nowrap">${p.name}: ${p.status}</div>
      </div>
      <div style="width:2px;height:8px;background:${YELLOW}"></div>
      <div style="width:12px;height:12px;border-radius:50%;background:${YELLOW};border:3px solid #0B0B0A;box-shadow:0 0 0 7px rgba(246,211,92,.22)"></div>
    </div>`);
}

/** Onde o percurso começou */
export function startMarker() {
  return wrap(`
    <div style="display:flex;align-items:center;filter:drop-shadow(0 4px 10px rgba(0,0,0,.5))">
      <div style="width:24px;height:24px;border-radius:50%;background:${YELLOW};border:2px solid #0B0B0A;display:grid;place-items:center;position:relative;z-index:1">${PLAY}</div>
      <div style="margin-left:-8px;padding:3px 10px 3px 13px;border-radius:0 999px 999px 0;background:${YELLOW};color:${INK};font-size:11px;font-weight:700;white-space:nowrap">Percurso iniciado</div>
    </div>`);
}

/** A loja: pino amarelo com o ícone de loja */
export function storePin() {
  return wrap(`
    <div style="display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 6px 14px rgba(0,0,0,.55))">
      <div style="width:34px;height:34px;border-radius:50%;background:${YELLOW};display:grid;place-items:center">${STORE}</div>
      <div style="width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-top:11px solid ${YELLOW};margin-top:-3px"></div>
    </div>`);
}
