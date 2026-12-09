/** Etiqueta da panfleteira no mapa: avatar ilustrado + nome + "em rota", com a ponta onde ela está */
export function walkerPill(p: { name: string; color: string }) {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:none;font-family:Poppins,system-ui,sans-serif';
  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:7px;padding:4px 12px 4px 4px;border-radius:999px;background:#F6D35C;color:#151514;box-shadow:0 8px 24px rgba(0,0,0,.5);font-size:13px;font-weight:600;white-space:nowrap">
      <svg width="26" height="26" viewBox="0 0 24 24" style="border-radius:50%;flex:none;background:#151514"><circle cx="12" cy="9.5" r="4.2" fill="${p.color}"/><path d="M3.5 22c1.2-4.6 4.6-6.6 8.5-6.6s7.3 2 8.5 6.6" fill="${p.color}"/></svg>
      <span>${p.name} · panfletando</span>
    </div>
    <div style="width:2px;height:10px;background:#F6D35C"></div>
    <div style="width:12px;height:12px;border-radius:50%;background:#F6D35C;border:3px solid #0B0B0A;box-shadow:0 0 0 6px rgba(246,211,92,.25)"></div>`;
  return el;
}

/** Loja (fictícia) no mapa: o ponto de partida do território */
export function storePin() {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:none;font-family:Poppins,system-ui,sans-serif';
  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:6px;padding:5px 10px 5px 6px;border-radius:10px;background:#F4F2EA;color:#151514;box-shadow:0 8px 24px rgba(0,0,0,.5);font-size:12px;font-weight:600;white-space:nowrap">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#151514" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9h18"/><path d="M9 20v-6h6v6"/></svg>
      Loja Copacabana
    </div>
    <div style="width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:8px solid #F4F2EA"></div>`;
  return el;
}
