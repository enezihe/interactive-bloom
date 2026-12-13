// Small UI helpers shared by both pieces: toast messages and exhibition mode.

let toastTimer = null;

/** Shows a short message at the top of the screen. Needs an element with id="toast". */
export function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = 0; }, 5200);
}

export function toggleFullscreen() {
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  const blocked = () => toast('Fullscreen is blocked in this view.');
  try {
    const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
    if (p && p.catch) p.catch(blocked);
  } catch (e) { blocked(); }
}

/**
 * Exhibition mode = fullscreen. The body gets the "exhibition" class so CSS can hide
 * the controls and the cursor; the callback receives true or false.
 */
export function onExhibitionMode(callback) {
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    document.body.classList.toggle('exhibition', on);
    callback(on);
  });
}

/** Single-key shortcuts, ignored while a modifier key is held. */
export function onKeys(map) {
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const fn = map[e.key.toLowerCase()];
    if (fn) fn();
  });
}
