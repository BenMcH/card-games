// Shared interaction feedback for every game: synthesized sounds, haptics,
// persistent appearance/sound preferences, and pointer-based card dragging.

const SOUND_KEY = 'card-table:sound';
const HAPTICS_KEY = 'card-table:haptics';
const THEME_KEY = 'card-table:theme';
const THEMES = ['system', 'light', 'dark'];
const HAPTICS = Object.freeze({
  lift: 5,
  select: 8,
  move: 12,
  invalid: [12, 35, 12],
  win: [18, 45, 18, 45, 30],
  toggle: 8,
});
const SOUND_NOTES = Object.freeze({
  select: [[620, 0.04, 0.02]],
  move: [[440, 0.05, 0.025], [660, 0.06, 0.02]],
  draw: [[340, 0.045, 0.022]],
  invalid: [[190, 0.09, 0.025]],
  toggle: [[520, 0.05, 0.022]],
  win: [[523, 0.12, 0.035], [659, 0.12, 0.035], [784, 0.16, 0.04]],
});

function readBoolean(key, fallback = false) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'boolean') return parsed;
    } catch { /* fall through to text values */ }
    if (raw === 'on' || raw === 'true' || raw === '1') return true;
    if (raw === 'off' || raw === 'false' || raw === '0') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

let soundEnabled = readBoolean(SOUND_KEY);
let hapticsEnabled = readBoolean(HAPTICS_KEY, true);
let audioContext = null;

function getAudio() {
  if (!soundEnabled) return null;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    if (!audioContext) audioContext = new Context();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    return audioContext;
  } catch {
    return null;
  }
}

function tone(context, frequency, start, duration, volume) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

function playSound(kind) {
  const notes = SOUND_NOTES[kind];
  if (!notes) return;
  const context = getAudio();
  if (!context) return;
  try {
    const start = context.currentTime + 0.012;
    let offset = 0;
    for (const [frequency, duration, volume] of notes) {
      tone(context, frequency, start + offset, duration, volume);
      offset += duration * 0.55;
    }
  } catch { /* audio is optional; gameplay continues */ }
}

export function haptic(kind) {
  if (!hapticsEnabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const pattern = HAPTICS[kind];
  if (!pattern) return;
  try {
    navigator.vibrate(pattern);
  } catch { /* unsupported or blocked haptics are fine */ }
}

export function feedback(kind) {
  if (!kind) return;
  haptic(kind);
  if (kind !== 'lift') playSound(kind);
}

export function isSoundEnabled() {
  return soundEnabled;
}

export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify(soundEnabled));
  } catch { /* the toggle still works for this visit */ }
  return soundEnabled;
}

export function initSoundControl(button) {
  if (!button) return;
  const paint = () => {
    button.setAttribute('aria-pressed', String(soundEnabled));
  };
  paint();
  button.addEventListener('click', () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    paint();
    if (next) feedback('toggle');
    else haptic('toggle');
  });
}

function setHapticsEnabled(enabled) {
  hapticsEnabled = enabled;
  try {
    localStorage.setItem(HAPTICS_KEY, JSON.stringify(hapticsEnabled));
  } catch { /* the toggle still works for this visit */ }
}

export function initHapticsControl(button) {
  if (!button) return;
  const paint = () => {
    button.setAttribute('aria-pressed', String(hapticsEnabled));
  };
  paint();
  button.addEventListener('click', () => {
    const next = !hapticsEnabled;
    setHapticsEnabled(next);
    paint();
    if (next) haptic('toggle');
  });
}

function readThemePreference() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return THEMES.includes(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

let themePreference = readThemePreference();
const darkQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function resolvedTheme() {
  if (themePreference === 'system') return darkQuery && darkQuery.matches ? 'dark' : 'light';
  return themePreference;
}

function applyTheme() {
  if (typeof document === 'undefined') return;
  const theme = resolvedTheme();
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePreference = themePreference;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1f18' : '#172b23');
}

export function setThemePreference(value) {
  if (!THEMES.includes(value)) return themePreference;
  themePreference = value;
  try {
    localStorage.setItem(THEME_KEY, themePreference);
  } catch { /* the choice still applies for this visit */ }
  applyTheme();
  return themePreference;
}

export function initThemeControl(select) {
  applyTheme();
  if (darkQuery) {
    const onChange = () => {
      if (themePreference === 'system') applyTheme();
    };
    if (typeof darkQuery.addEventListener === 'function') darkQuery.addEventListener('change', onChange);
    else if (typeof darkQuery.addListener === 'function') darkQuery.addListener(onChange);
  }
  if (!select) return;
  select.value = themePreference;
  select.addEventListener('change', () => {
    setThemePreference(select.value);
    select.value = themePreference;
  });
}

applyTheme();

// ---------------------------------------------------------------------------
// Pointer dragging
// ---------------------------------------------------------------------------

export function installDrag(root, options = {}) {
  if (!root || typeof root.addEventListener !== 'function') return () => {};

  const cardSelector = options.cardSelector || '.playing-card';
  let active = null;
  let suppressor = null;

  function onSuppressorPointerDown() {
    releaseSuppressor();
  }

  function releaseSuppressor() {
    if (!suppressor) return;
    clearTimeout(suppressor.timer);
    document.removeEventListener('click', onClickCapture, true);
    document.removeEventListener('pointerdown', onSuppressorPointerDown, true);
    suppressor = null;
  }

  function armSuppressor(card) {
    releaseSuppressor();
    const state = { card, timer: null };
    state.timer = setTimeout(releaseSuppressor, 500);
    suppressor = state;
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('pointerdown', onSuppressorPointerDown, true);
  }

  function onClickCapture(event) {
    if (!suppressor) return;
    if (event.detail === 0) return;
    const card = suppressor.card;
    if (card && (card === event.target || (typeof card.contains === 'function' && card.contains(event.target)))) {
      event.preventDefault();
      event.stopPropagation();
      releaseSuppressor();
    }
  }

  function canStart(card, event) {
    if (!card || card.disabled || card.getAttribute('aria-disabled') === 'true') return false;
    if (card.classList.contains('is-static')) return false;
    try {
      return options.canStart ? Boolean(options.canStart(card, event)) : true;
    } catch {
      return false;
    }
  }

  function resolveTarget(hit, card) {
    if (!hit) return null;
    try {
      const target = options.resolveTarget ? options.resolveTarget(hit, card) : hit.closest(cardSelector);
      return target && target !== card ? target : null;
    } catch {
      return null;
    }
  }

  function removeTracking() {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerCancel);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', onWindowBlur);
  }

  function clearHover(a) {
    if (!a || !a.hover) return;
    a.hover.classList.remove('is-drop-hover');
    a.hover = null;
  }

  function finishVisual(a) {
    clearHover(a);
    if (a.ghost) {
      a.ghost.remove();
      a.ghost = null;
    }
    a.card.classList.remove('is-dragging-source');
    document.documentElement.classList.remove('is-card-dragging');
  }

  function updateGhost(a, x, y) {
    if (!a.ghost) return;
    a.ghost.style.left = `${x - a.offsetX}px`;
    a.ghost.style.top = `${y - a.offsetY}px`;
  }

  function updateHover(a, x, y) {
    const hit = document.elementFromPoint(x, y);
    const target = resolveTarget(hit, a.card);
    if (target === a.hover) return;
    clearHover(a);
    if (!target) return;
    a.hover = target;
    target.classList.add('is-drop-hover');
  }

  function startDrag(a, x, y) {
    const rect = a.card.getBoundingClientRect();
    const ghost = a.card.cloneNode(true);
    ghost.classList.remove('is-dragging-source');
    ghost.classList.add('card-drag-ghost');
    ghost.removeAttribute('id');
    ghost.removeAttribute('data-focus');
    ghost.removeAttribute('data-focus-key');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('tabindex', '-1');
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.margin = '0';
    ghost.style.left = `${x - (a.startX - rect.left)}px`;
    ghost.style.top = `${y - (a.startY - rect.top)}px`;
    a.offsetX = a.startX - rect.left;
    a.offsetY = a.startY - rect.top;
    a.ghost = ghost;
    document.body.append(ghost);
    a.card.classList.add('is-dragging-source');
    document.documentElement.classList.add('is-card-dragging');
    a.dragging = true;
    feedback('lift');
    updateHover(a, x, y);
  }

  function onPointerDown(event) {
    if (active) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.isPrimary === false) return;
    const card = event.target && typeof event.target.closest === 'function'
      ? event.target.closest(cardSelector)
      : null;
    if (!card || !root.contains(card) || !canStart(card, event)) return;
    active = {
      pointerId: event.pointerId,
      card,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: 0,
      offsetY: 0,
      ghost: null,
      hover: null,
      dragging: false,
    };
    document.addEventListener('pointermove', onPointerMove, { passive: false });
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onWindowBlur);
  }

  function onPointerMove(event) {
    if (!active || event.pointerId !== active.pointerId) return;
    if (!active.dragging) {
      const dx = event.clientX - active.startX;
      const dy = event.clientY - active.startY;
      if (Math.hypot(dx, dy) < 7) return;
      if (!active.card.isConnected) {
        cancelActive(false);
        return;
      }
      startDrag(active, event.clientX, event.clientY);
    }
    if (event.cancelable) event.preventDefault();
    updateGhost(active, event.clientX, event.clientY);
    updateHover(active, event.clientX, event.clientY);
  }

  function onPointerUp(event) {
    if (!active || event.pointerId !== active.pointerId) return;
    const a = active;
    if (!a.dragging) {
      removeTracking();
      active = null;
      return;
    }
    if (event.cancelable) event.preventDefault();
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const target = resolveTarget(hit, a.card);
    const card = a.card;
    finishVisual(a);
    removeTracking();
    active = null;
    armSuppressor(card);
    if (!card.isConnected) {
      options.onCancel?.(card);
      return;
    }
    try {
      options.onDrop?.(card, target, { hit, x: event.clientX, y: event.clientY });
    } catch (error) {
      console.warn('Card drop failed', error);
      options.onCancel?.(card);
    }
  }

  function cancelActive(suppress) {
    const a = active;
    if (!a) return;
    const wasDragging = a.dragging;
    finishVisual(a);
    removeTracking();
    active = null;
    if (suppress && wasDragging) armSuppressor(a.card);
    if (wasDragging) {
      try { options.onCancel?.(a.card); } catch { /* ignore */ }
    }
  }

  function onPointerCancel(event) {
    if (!active || event.pointerId !== active.pointerId) return;
    cancelActive(false);
  }

  function onKeyDown(event) {
    if (event.key !== 'Escape' || !active) return;
    event.preventDefault();
    cancelActive(true);
  }

  function onWindowBlur() {
    cancelActive(false);
  }

  root.addEventListener('pointerdown', onPointerDown);

  return function uninstallDrag() {
    cancelActive(false);
    releaseSuppressor();
    root.removeEventListener('pointerdown', onPointerDown);
  };
}
