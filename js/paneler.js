// Bottenark, dialoger och toast. Ingen spellogik.
const $ = s => document.querySelector(s);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let aktivPanel = null, vidStang = null;

export function oppnaPanel(id, titel, html, { stang = true, onStang } = {}) {
  aktivPanel = id; vidStang = onStang || null;
  $('#arkTitel').textContent = titel;
  $('#arkKropp').innerHTML = html;
  $('#arkStang').hidden = !stang;
  $('#ark').classList.add('pa'); $('#bakom').classList.add('pa');
  $('#ark').scrollTop = 0;
  return $('#arkKropp');
}

export function stangPanel() {
  if (!aktivPanel) return;
  aktivPanel = null;
  $('#ark').classList.remove('pa'); $('#bakom').classList.remove('pa');
  const f = vidStang; vidStang = null; if (f) f();
}

export const panelId = () => aktivPanel;

export function dialog(text, knappar = ['OK']) {
  return new Promise(klar => {
    $('#dialogText').textContent = text;
    const box = $('#dialogKnappar');
    box.innerHTML = knappar.map((k, i) => `<button data-i="${i}">${esc(k)}</button>`).join('');
    $('#dialog').classList.add('pa');
    box.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      $('#dialog').classList.remove('pa'); box.onclick = null; klar(knappar[+b.dataset.i]);
    };
  });
}

let toastTimer = 0;
export function toast(text, ms = 2200) {
  const t = $('#toast'); t.textContent = text;
  t.classList.remove('pa'); void t.offsetWidth; t.classList.add('pa');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('pa'), ms);
}

$('#arkStang').addEventListener('click', stangPanel);
$('#bakom').addEventListener('click', () => { if (!$('#arkStang').hidden) stangPanel(); });
