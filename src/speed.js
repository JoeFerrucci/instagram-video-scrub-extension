/*
 * Instagram Video Scrubber — playback speed.
 *
 * Exposes `globalThis.IGScrubberSpeed` to content.js. Content scripts run in
 * an isolated world, so this global is invisible to Instagram's page.
 *
 * - createStore(): one remembered speed for every video (chrome.storage.local,
 *   kept in sync across tabs).
 * - createMenu(root, store, { togglePlay }): the play/pause and gear buttons
 *   and the settings panel, rendered in content.js's Shadow DOM overlay and
 *   positioned by its frame loop.
 */
(() => {
  'use strict';

  if (globalThis.IGScrubberSpeed) return;

  const MIN = 0.25;
  const MAX = 4;
  const STEP = 0.25;
  const PRESETS = [1, 1.25, 1.5, 2, 3];

  const GEAR_SIZE = 28; // matches Instagram's mute button
  const GEAR_GAP = 8; // space between gear and mute button / gear and panel
  const FALLBACK_RIGHT = 52; // when the mute button can't be found
  const FALLBACK_BOTTOM = 16;
  const MAIN_WIDTH = 300;
  const SPEED_WIDTH = 330;

  const snap = (v) => Math.min(MAX, Math.max(MIN, Math.round(v / STEP) * STEP));
  const formatReadout = (v) => `${v.toFixed(2)}x`; // 1.00x
  const formatValue = (v) => (v === 1 ? 'Normal' : `${v}x`); // Normal, 1.5x
  const formatChip = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v)); // 1.0, 1.25

  // ---- Speed store --------------------------------------------------------

  function createStore() {
    let speed = 1;
    const listeners = new Set();
    const emit = () => listeners.forEach((fn) => fn(speed));

    // chrome.* throws once the extension is reloaded or removed while this
    // page stays open ("Extension context invalidated"); the page keeps
    // working, it just stops saving.
    const storage = (() => {
      try {
        return chrome.storage.local;
      } catch {
        return null;
      }
    })();

    try {
      storage
        ?.get('speed')
        .then(({ speed: saved }) => {
          if (typeof saved === 'number' && snap(saved) !== speed) {
            speed = snap(saved);
            emit();
          }
        })
        .catch(() => {});
      chrome.storage.onChanged.addListener((changes, area) => {
        const next = changes.speed?.newValue;
        if (area !== 'local' || typeof next !== 'number' || snap(next) === speed) return;
        speed = snap(next);
        emit();
      });
    } catch {
      // No storage: speed lasts for this page only.
    }

    return {
      get: () => speed,
      set(value) {
        const next = snap(value);
        if (next === speed) return;
        speed = next;
        emit();
        try {
          storage?.set({ speed: next }).catch(() => {});
        } catch {
          // Extension context invalidated.
        }
      },
      onChange: (fn) => listeners.add(fn),
    };
  }

  // ---- Icons --------------------------------------------------------------

  function gearPath() {
    // Six rounded teeth around a ring (rounded by stroke-linejoin).
    const pt = (r, deg) => {
      const a = (deg * Math.PI) / 180;
      return `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
    };
    let d = '';
    for (let i = 0; i < 6; i++) {
      const a = i * 60 - 90;
      d += `${i ? 'L' : 'M'}${pt(7.6, a - 22)}L${pt(10, a - 11)}L${pt(10, a + 11)}L${pt(7.6, a + 22)}`;
    }
    return `${d}Z`;
  }

  const svg = (body, size = 24) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

  const ICONS = {
    gear: svg(`<path d="${gearPath()}"/><circle cx="12" cy="12" r="3"/>`, 18),
    gauge: svg('<path d="M20.46 8.92A9 9 0 1 1 16.5 4.21"/><path d="M12 12l4.2-4.2"/>'),
    chevronRight: svg('<path d="M9 6l6 6-6 6"/>', 20),
    chevronLeft: svg('<path d="M15 6l-6 6 6 6"/>', 22),
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<rect x="6" y="4.5" width="4" height="15" rx="1.2"/><rect x="14" y="4.5" width="4" height="15" rx="1.2"/></svg>',
  };

  // ---- Styles -------------------------------------------------------------

  const STYLES = `
    button {
      all: unset;
      box-sizing: border-box;
      cursor: pointer;
    }
    button:focus-visible { outline: 2px solid rgba(255, 255, 255, 0.8); outline-offset: 2px; }

    .scrim {
      position: fixed;
      z-index: 1;
      display: none;
      pointer-events: auto;
    }
    .scrim.show { display: block; }

    .gear,
    .play {
      position: fixed;
      left: 0;
      top: 0;
      z-index: 3;
      width: ${GEAR_SIZE}px;
      height: ${GEAR_SIZE}px;
      display: none;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      color: #fff;
      background: rgba(48, 48, 48, 0.4);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      pointer-events: auto;
    }
    .gear.show,
    .play.show { display: flex; }
    .play svg { width: 14px; height: 14px; }
    .gear svg { width: 16px; height: 16px; transition: transform 250ms ease; }
    .gear[aria-expanded="true"] svg { transform: rotate(30deg); }

    .panel {
      --max-width: 100vw;
      position: fixed;
      z-index: 4;
      overflow: hidden;
      border-radius: 12px;
      color: #f1f1f1;
      background: rgba(15, 15, 15, 0.94);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      box-shadow: 0 4px 32px rgba(0, 0, 0, 0.4);
      font: 400 15px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
      user-select: none;
      -webkit-user-select: none;
      pointer-events: auto;
      visibility: hidden;
      opacity: 0;
      transition:
        width 250ms cubic-bezier(0.4, 0, 0.2, 1),
        height 250ms cubic-bezier(0.4, 0, 0.2, 1),
        opacity 120ms ease,
        visibility 0s linear 120ms;
    }
    .panel.open {
      visibility: visible;
      opacity: 1;
      transition:
        width 250ms cubic-bezier(0.4, 0, 0.2, 1),
        height 250ms cubic-bezier(0.4, 0, 0.2, 1),
        opacity 120ms ease;
    }

    .view {
      position: absolute;
      left: 0;
      top: 0;
      box-sizing: border-box;
      transition: transform 250ms cubic-bezier(0.4, 0, 0.2, 1);
    }
    .view.left { transform: translateX(-100%); }
    .view.right { transform: translateX(100%); }
    .panel.no-anim, .panel.no-anim .view { transition: none; }

    /* Main view */
    .main { width: min(${MAIN_WIDTH}px, var(--max-width)); padding: 8px; }
    .row {
      display: flex;
      align-items: center;
      gap: 16px;
      width: 100%;
      height: 48px;
      padding: 0 8px 0 12px;
      border-radius: 8px;
    }
    .row:hover { background: rgba(255, 255, 255, 0.1); }
    .row-icon { display: flex; flex: none; }
    .row-label { flex: 1; white-space: nowrap; }
    .row-value { display: flex; align-items: center; gap: 4px; color: #aaa; white-space: nowrap; }

    /* Speed view */
    .speed { width: min(${SPEED_WIDTH}px, var(--max-width)); padding-bottom: 16px; }
    .header {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      height: 56px;
      padding: 0 16px 0 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.2);
      font-weight: 500;
    }
    .header svg { flex: none; }
    .readout {
      margin: 20px 0 16px;
      text-align: center;
      font-size: 20px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .slider-row {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 0 16px;
    }
    .step {
      flex: none;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.1);
      text-align: center;
      font-size: 20px;
      font-weight: 600;
      line-height: 32px;
    }
    .step:hover { background: rgba(255, 255, 255, 0.2); }
    .step:disabled { opacity: 0.4; cursor: default; background: rgba(255, 255, 255, 0.1); }

    input[type="range"] {
      --pct: 20%;
      flex: 1;
      min-width: 0;
      height: 18px;
      margin: 0;
      background: transparent;
      cursor: pointer;
      -webkit-appearance: none;
      appearance: none;
    }
    input[type="range"]:focus { outline: none; }
    input[type="range"]::-webkit-slider-runnable-track {
      height: 4px;
      border-radius: 2px;
      background: linear-gradient(to right, #fff var(--pct), rgba(255, 255, 255, 0.5) var(--pct));
    }
    input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 18px;
      height: 18px;
      margin-top: -7px;
      border-radius: 50%;
      background: #fff;
    }
    input[type="range"]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.35); }

    .chips {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-top: 20px;
      padding: 0 16px;
    }
    .chip-wrap { display: flex; flex: 1; flex-direction: column; align-items: center; gap: 6px; min-width: 0; }
    .chip {
      width: 100%;
      height: 30px;
      border-radius: 15px;
      background: rgba(255, 255, 255, 0.1);
      text-align: center;
      font-size: 14px;
      font-weight: 500;
      line-height: 30px;
    }
    .chip:hover { background: rgba(255, 255, 255, 0.2); }
    .chip-note { font-size: 12px; color: #aaa; }

    @media (prefers-reduced-motion: reduce) {
      .panel, .panel.open, .view, .gear svg { transition: none; }
    }
  `;

  // ---- Menu ---------------------------------------------------------------

  /** Stop events from reaching page-level listeners (Instagram's shortcuts, etc.). */
  const STOP_EVENTS = [
    'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick',
    'touchstart', 'touchend', 'keydown', 'keyup', 'keypress',
  ];
  const stop = (e) => e.stopPropagation();

  function createMenu(root, store, { togglePlay }) {
    const style = document.createElement('style');
    style.textContent = STYLES;

    const scrim = document.createElement('div');
    scrim.className = 'scrim';

    const gear = document.createElement('button');
    gear.className = 'gear';
    gear.setAttribute('aria-label', 'Settings');
    gear.setAttribute('aria-haspopup', 'true');
    gear.setAttribute('aria-expanded', 'false');
    gear.innerHTML = ICONS.gear;

    const play = document.createElement('button');
    play.className = 'play';
    let playShowsPaused = null; // icon state last rendered

    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Video settings');
    panel.innerHTML = `
      <div class="view main">
        <button class="row" data-action="speed-view">
          <span class="row-icon">${ICONS.gauge}</span>
          <span class="row-label">Playback speed</span>
          <span class="row-value"><span class="value"></span>${ICONS.chevronRight}</span>
        </button>
      </div>
      <div class="view speed right">
        <button class="header" data-action="main-view" aria-label="Back to settings">
          ${ICONS.chevronLeft}<span>Playback speed</span>
        </button>
        <div class="readout" aria-live="polite"></div>
        <div class="slider-row">
          <button class="step" data-action="minus" aria-label="Decrease speed">-</button>
          <input type="range" min="${MIN}" max="${MAX}" step="${STEP}" aria-label="Playback speed">
          <button class="step" data-action="plus" aria-label="Increase speed">+</button>
        </div>
        <div class="chips">
          ${PRESETS.map(
            (v) =>
              `<div class="chip-wrap"><button class="chip" data-speed="${v}">${formatChip(v)}</button>` +
              `${v === 1 ? '<span class="chip-note">Normal</span>' : ''}</div>`
          ).join('')}
        </div>
      </div>`;

    root.append(style, scrim, play, gear, panel);

    const views = { main: panel.querySelector('.main'), speed: panel.querySelector('.speed') };
    const valueEl = panel.querySelector('.value');
    const readout = panel.querySelector('.readout');
    const range = panel.querySelector('input[type="range"]');
    const minus = panel.querySelector('[data-action="minus"]');
    const plus = panel.querySelector('[data-action="plus"]');

    let isOpen = false;
    let menuVideo = null; // video the open menu controls
    let gearVideo = null; // video the gear is currently shown for
    let current = 'main';

    for (const type of STOP_EVENTS) {
      panel.addEventListener(type, stop);
      gear.addEventListener(type, stop);
      play.addEventListener(type, stop);
      scrim.addEventListener(type, stop);
    }

    // ---- State -> UI

    function renderSpeed(speed) {
      valueEl.textContent = formatValue(speed);
      readout.textContent = formatReadout(speed);
      range.value = String(speed);
      range.style.setProperty('--pct', `${((speed - MIN) / (MAX - MIN)) * 100}%`);
      minus.disabled = speed <= MIN;
      plus.disabled = speed >= MAX;
    }
    store.onChange(renderSpeed);
    renderSpeed(store.get());

    function showView(name, animate) {
      const forward = name === 'speed';
      if (!animate) panel.classList.add('no-anim');
      views.main.classList.toggle('left', forward);
      views.speed.classList.toggle('right', !forward);
      views[name].inert = false;
      views[forward ? 'main' : 'speed'].inert = true;
      const target = views[name];
      panel.style.width = `${target.offsetWidth}px`;
      panel.style.height = `${target.offsetHeight}px`;
      if (!animate) {
        void panel.offsetWidth; // apply without transition
        panel.classList.remove('no-anim');
      }
      current = name;
    }

    function focusFirst(view) {
      view.querySelector('button, input')?.focus({ preventScroll: true });
    }

    // ---- Open / close

    function open(video) {
      if (!video) return;
      isOpen = true;
      menuVideo = video;
      gear.setAttribute('aria-expanded', 'true');
      panel.classList.add('open');
      scrim.classList.add('show');
      showView('main', false);
    }

    function close() {
      if (!isOpen) return;
      const hadFocus = root.activeElement && panel.contains(root.activeElement);
      isOpen = false;
      menuVideo = null;
      gear.setAttribute('aria-expanded', 'false');
      panel.classList.remove('open');
      scrim.classList.remove('show');
      if (hadFocus) gear.focus({ preventScroll: true });
    }

    gear.addEventListener('click', () => (isOpen ? close() : open(gearVideo)));
    scrim.addEventListener('click', close);
    play.addEventListener('click', () => {
      if (!gearVideo) return;
      togglePlay(gearVideo);
      renderPlay(gearVideo.paused);
    });

    function renderPlay(paused) {
      if (paused === playShowsPaused) return;
      playShowsPaused = paused;
      play.innerHTML = paused ? ICONS.play : ICONS.pause;
      play.setAttribute('aria-label', paused ? 'Play' : 'Pause');
    }

    panel.addEventListener('click', (e) => {
      const target = e.target.closest('button');
      if (!target) return;
      const keyboard = e.detail === 0; // activated with Enter/Space
      switch (target.dataset.action) {
        case 'speed-view':
          showView('speed', true);
          if (keyboard) focusFirst(views.speed);
          return;
        case 'main-view':
          showView('main', true);
          if (keyboard) focusFirst(views.main);
          return;
        case 'minus':
          store.set(store.get() - STEP);
          return;
        case 'plus':
          store.set(store.get() + STEP);
          return;
      }
      if (target.dataset.speed) store.set(Number(target.dataset.speed));
    });

    range.addEventListener('input', () => store.set(Number(range.value)));

    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowLeft' && current === 'speed' && e.target !== range) {
        showView('main', true);
        focusFirst(views.main);
      }
    });

    // Escape with focus elsewhere on the page; capture phase so Instagram's
    // own Escape handling (closing a post modal) doesn't also fire.
    window.addEventListener(
      'keydown',
      (e) => {
        if (isOpen && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      },
      true
    );

    // Clicks anywhere outside the overlay close the menu. Clicks on the
    // menu's video land on the scrim instead, so Instagram never sees them.
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (isOpen && !e.composedPath().includes(root.host)) close();
      },
      true
    );

    // ---- Placement (called every frame by content.js)

    /**
     * @param {HTMLVideoElement|null} video  video to show the buttons for, or null to hide them
     * @param {DOMRect} rect                 the video's bounding rect
     * @param {DOMRect|null} muteRect         Instagram's mute button, if found
     */
    function place(video, rect, muteRect) {
      if (!video) {
        gear.classList.remove('show');
        play.classList.remove('show');
        gearVideo = null;
        return;
      }
      gearVideo = video;

      let gearLeft;
      let gearTop;
      let anchorRight;
      if (muteRect) {
        gearLeft = muteRect.left - GEAR_GAP - GEAR_SIZE;
        gearTop = muteRect.top + (muteRect.height - GEAR_SIZE) / 2;
        anchorRight = muteRect.right;
      } else {
        gearLeft = rect.right - FALLBACK_RIGHT - GEAR_SIZE;
        gearTop = rect.bottom - FALLBACK_BOTTOM - GEAR_SIZE;
        anchorRight = rect.right - (FALLBACK_RIGHT - GEAR_GAP - GEAR_SIZE);
      }
      gear.classList.add('show');
      gear.style.transform = `translate(${gearLeft}px, ${gearTop}px)`;
      renderPlay(video.paused);
      play.classList.add('show');
      play.style.transform = `translate(${gearLeft - GEAR_GAP - GEAR_SIZE}px, ${gearTop}px)`;

      if (!isOpen) return;
      scrim.style.left = `${rect.left}px`;
      scrim.style.top = `${rect.top}px`;
      scrim.style.width = `${rect.width}px`;
      scrim.style.height = `${rect.height}px`;

      const maxWidth = Math.max(160, Math.min(rect.width - 16, window.innerWidth - 16));
      const maxValue = `${maxWidth}px`;
      if (panel.style.getPropertyValue('--max-width') !== maxValue) {
        panel.style.setProperty('--max-width', maxValue);
        showView(current, false);
      }
      panel.style.right = `${Math.max(8, window.innerWidth - anchorRight)}px`;
      panel.style.bottom = `${window.innerHeight - (gearTop - GEAR_GAP)}px`;
    }

    return {
      place,
      open,
      close,
      isOpen: () => isOpen,
      get video() {
        return menuVideo;
      },
    };
  }

  globalThis.IGScrubberSpeed = { createStore, createMenu, MIN, MAX, STEP, PRESETS };
})();
