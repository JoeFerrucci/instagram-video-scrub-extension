/*
 * Instagram Video Scrubber
 *
 * Adds a draggable seek bar to Instagram videos (feed, Reels, post modals).
 *
 * The bars live in one overlay layer attached to <html>, outside Instagram's
 * React tree. Each bar is positioned over the bottom edge of its <video> every
 * animation frame while that video is on screen. Keeping the overlay outside
 * Instagram's DOM means React re-renders can't remove it, Instagram's
 * transparent tap-to-pause overlays can't cover it, and clicks on it never
 * reach Instagram's handlers (so scrubbing doesn't toggle pause or mute).
 *
 * The play/pause button, playback speed gear and menu (speed.js) and keyboard shortcuts
 * (shortcuts.js) load first and share the same overlay and frame loop.
 */
(() => {
  'use strict';

  if (window.__igVideoScrubberLoaded) return;
  window.__igVideoScrubberLoaded = true;

  const HIT_HEIGHT = 16; // px, grabbable area at the bottom of the video
  const MIN_VIDEO_WIDTH = 120; // px, skip thumbnails and tiny previews
  const MIN_VIDEO_HEIGHT = 80;

  const STYLES = `
    .bar {
      position: fixed;
      left: 0;
      top: 0;
      z-index: 2; /* above the speed menu's scrim, below the gear and panel */
      height: ${HIT_HEIGHT}px;
      display: none;
      pointer-events: auto;
      cursor: pointer;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .bar.show { display: block; }

    .track {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 3px;
      background: rgba(255, 255, 255, 0.25);
      box-shadow: 0 0 3px rgba(0, 0, 0, 0.35); /* visible on bright video */
      transition: height 120ms ease;
    }
    .bar.hover .track,
    .bar:hover .track,
    .bar.dragging .track { height: 5px; }

    .buffer,
    .fill {
      position: absolute;
      inset: 0;
      transform-origin: left center;
      transform: scaleX(0);
    }
    .buffer { background: rgba(255, 255, 255, 0.4); }
    .fill { background: #fff; }

    .thumb {
      position: absolute;
      top: 50%;
      left: 0;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 0 2px rgba(0, 0, 0, 0.5);
      transform: translate(-50%, -50%) scale(0);
      transition: transform 120ms ease;
    }
    .bar:hover .thumb,
    .bar.dragging .thumb { transform: translate(-50%, -50%) scale(1); }

    .tooltip {
      position: absolute;
      bottom: ${HIT_HEIGHT}px;
      left: 0;
      display: none;
      padding: 3px 6px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.75);
      color: #fff;
      font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      transform: translateX(-50%);
      pointer-events: none;
    }
    .bar:hover .tooltip,
    .bar.dragging .tooltip { display: block; }
  `;

  /** @type {Map<HTMLVideoElement, ReturnType<typeof createBar>>} */
  const bars = new Map();
  let rafId = 0;
  let pointerX = -1;
  let pointerY = -1;

  // ---- Overlay layer ------------------------------------------------------

  const host = document.createElement('div');
  host.id = 'ig-video-scrubber';
  host.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;overflow:visible;' +
    'pointer-events:none;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = STYLES;
  root.appendChild(style);

  // ---- Playback speed -----------------------------------------------------

  const { createStore, createMenu, STEP: SPEED_STEP } = globalThis.IGScrubberSpeed;
  const speed = createStore();
  const menu = createMenu(root, speed, { togglePlay });

  /** Stories keep 1x: Instagram advances them on its own timer. */
  function applySpeed(video) {
    const rate = isStoriesPage() ? 1 : speed.get();
    if (video.playbackRate !== rate) video.playbackRate = rate;
    if (video.defaultPlaybackRate !== rate) video.defaultPlaybackRate = rate;
  }

  speed.onChange(() => {
    for (const video of bars.keys()) applySpeed(video);
  });

  /** @type {WeakMap<HTMLVideoElement, {el: Element|null, checkedAt: number}>} */
  const muteCache = new WeakMap();

  /**
   * Instagram's mute button for a video, if it can be found, so the gear can
   * sit beside it. Its icon's aria-label is "Audio is playing" / "Audio is
   * muted" (in English; other languages fall back to a fixed offset).
   */
  function findMuteButton(video, rect) {
    const inside = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left >= rect.left && r.right <= rect.right &&
        r.top >= rect.top && r.bottom <= rect.bottom;
    };
    const cached = muteCache.get(video);
    if (cached?.el?.isConnected && inside(cached.el)) return cached.el;

    const now = performance.now();
    if (cached && now - cached.checkedAt < 500) return null; // don't search every frame
    let found = null;
    let node = video.parentElement;
    for (let i = 0; i < 10 && node && !found; i++, node = node.parentElement) {
      for (const icon of node.querySelectorAll('svg[aria-label*="audio" i]')) {
        const button = icon.closest('[role="button"], button') || icon.parentElement;
        if (button && inside(button)) {
          found = button;
          break;
        }
      }
    }
    muteCache.set(video, { el: found, checkedAt: now });
    return found;
  }

  // ---- Keyboard shortcuts -------------------------------------------------

  /** Video the keyboard acts on; updated every frame (hovered, else most visible). */
  let keyTarget = null;

  // When the user last did anything (see toggleVia's guard). Registered before
  // the shortcut handler so the key that triggers a toggle is recorded before
  // the toggle starts and doesn't count as the user taking over.
  let lastUserInput = 0;
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(type, () => (lastUserInput = performance.now()), {
      capture: true,
      passive: true,
    });
  }

  globalThis.IGScrubberShortcuts.createShortcuts(root, {
    getTargetVideo: () => (keyTarget && keyTarget.isConnected ? keyTarget : null),
    speed,
    speedStep: SPEED_STEP,
    toggleMute,
    togglePlay,
  });

  /*
   * Play/pause and mute go through Instagram's own controls when we can find
   * them, so its icons (and its remembered mute preference) stay in sync.
   * That is a nicety: the result, with no delay, is what matters. Each toggle
   * decides the state it wants, clicks Instagram's control (which acts
   * synchronously today), and if the video isn't in that state right after,
   * sets it directly in the same keypress, even if Instagram's UI then
   * disagrees. A short guard re-applies the state if a late change from
   * Instagram undoes it, unless the user did anything else in the meantime
   * (clicked, scrolled to another Reel, pressed a key).
   */
  const LATE_CHANGE_GUARD_MS = 500;
  /** @type {WeakMap<HTMLVideoElement, Record<string, () => void>>} active guard cleanups */
  const guards = new WeakMap();

  function toggleVia(video, kind, current, button, force, events) {
    const want = !current();
    if (button) {
      try {
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      } catch {
        // Ignore; the state is applied directly below.
      }
    }
    if (current() !== want) force(want);

    const active = guards.get(video) || {};
    active[kind]?.();
    const start = performance.now();
    const onChange = () => {
      if (lastUserInput > start) cleanup(); // the user took over
      else if (current() !== want) force(want);
    };
    const timer = setTimeout(cleanup, LATE_CHANGE_GUARD_MS);
    function cleanup() {
      clearTimeout(timer);
      for (const type of events) video.removeEventListener(type, onChange);
      if (active[kind] === cleanup) delete active[kind];
    }
    for (const type of events) video.addEventListener(type, onChange);
    active[kind] = cleanup;
    guards.set(video, active);
  }

  function toggleMute(video) {
    toggleVia(
      video,
      'mute',
      () => video.muted,
      findMuteButton(video, video.getBoundingClientRect()),
      (muted) => {
        video.muted = muted;
      },
      ['volumechange']
    );
  }

  function togglePlay(video) {
    // `want` is "paused"; `paused` flips synchronously when play()/pause() is called.
    toggleVia(
      video,
      'play',
      () => video.paused,
      findPlayToggle(video),
      (paused) => {
        if (paused) video.pause();
        else video.play().catch(() => {});
      },
      ['play', 'pause']
    );
  }

  /**
   * Instagram's play/pause click layer for a video, if it has one: a
   * role="button" at the video's center, inside the video's box and not
   * inside a link. Reels have one (and draw their own play icon from its
   * clicks, so pausing through the media API leaves that icon wrong). Feed
   * videos are links to the Reel and post modals have no button; those use
   * the media API.
   */
  function findPlayToggle(video) {
    const rect = video.getBoundingClientRect();
    // Hit-test the center of the on-screen part (off-screen points hit nothing).
    const x = (Math.max(rect.left, 0) + Math.min(rect.right, window.innerWidth)) / 2;
    const y = (Math.max(rect.top, 0) + Math.min(rect.bottom, window.innerHeight)) / 2;
    const top = document.elementsFromPoint(x, y).find((el) => el !== host);
    if (!top || top === video) return null;
    const button = top.closest('[role="button"]');
    if (!button || button.closest('a[href]') || button.contains(video)) return null;
    const r = button.getBoundingClientRect();
    const inside =
      r.left >= rect.left - 1 && r.right <= rect.right + 1 &&
      r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1;
    return inside ? button : null;
  }

  function ensureHost() {
    if (!host.isConnected) document.documentElement.appendChild(host);
  }

  // ---- Helpers ------------------------------------------------------------

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  function formatTime(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  function hasUsableDuration(video) {
    return Number.isFinite(video.duration) && video.duration > 0;
  }

  function bufferedEnd(video) {
    const { buffered, currentTime } = video;
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= currentTime && currentTime <= buffered.end(i)) {
        return buffered.end(i);
      }
    }
    return 0;
  }

  /** Topmost visible Instagram modal, if one is open. */
  function openDialog() {
    const dialogs = document.querySelectorAll('[role="dialog"]');
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const r = dialogs[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return dialogs[i];
    }
    return null;
  }

  function isStoriesPage() {
    return location.pathname.startsWith('/stories/');
  }

  /** Stop pointer/mouse events on our bar from reaching page-level listeners. */
  function swallow(e) {
    e.stopPropagation();
  }

  // ---- Per-video bar ------------------------------------------------------

  function createBar(video) {
    const el = document.createElement('div');
    el.className = 'bar';
    el.innerHTML =
      '<div class="track"><div class="buffer"></div><div class="fill"></div>' +
      '<div class="thumb"></div></div><div class="tooltip"></div>';

    const state = {
      el,
      buffer: el.querySelector('.buffer'),
      fill: el.querySelector('.fill'),
      thumb: el.querySelector('.thumb'),
      tooltip: el.querySelector('.tooltip'),
      inView: false,
      dragging: false,
      dragTime: 0,
      pendingSeek: null,
      tooltipText: '',
      onSeeked: null,
      onSpeedEvent: null,
    };

    const timeAt = (clientX) => {
      const r = el.getBoundingClientRect();
      return clamp((clientX - r.left) / r.width, 0, 1) * video.duration;
    };

    const showTooltip = (clientX, time) => {
      const r = el.getBoundingClientRect();
      const text = `${formatTime(time)} / ${formatTime(video.duration)}`;
      if (text !== state.tooltipText) {
        state.tooltip.textContent = text;
        state.tooltipText = text;
      }
      // Keep the tooltip inside the video's width.
      const half = state.tooltip.offsetWidth / 2;
      const x = clamp(clientX - r.left, half, Math.max(half, r.width - half));
      state.tooltip.style.left = `${x}px`;
    };

    // Seeking while a previous seek is still in flight makes Chrome drop
    // frames and stutter; queue the latest target and apply it on 'seeked'.
    const seek = (time) => {
      if (video.seeking) {
        state.pendingSeek = time;
      } else {
        state.pendingSeek = null;
        video.currentTime = time;
      }
    };
    state.onSeeked = () => {
      if (state.pendingSeek !== null) seek(state.pendingSeek);
    };
    video.addEventListener('seeked', state.onSeeked);

    state.onSpeedEvent = () => applySpeed(video);
    video.addEventListener('loadedmetadata', state.onSpeedEvent);
    video.addEventListener('play', state.onSpeedEvent);
    applySpeed(video);

    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.button !== 0 || !hasUsableDuration(video)) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      state.dragging = true;
      state.dragTime = timeAt(e.clientX);
      el.classList.add('dragging');
      showTooltip(e.clientX, state.dragTime);
      seek(state.dragTime);
      kick();
    });

    el.addEventListener('pointermove', (e) => {
      e.stopPropagation();
      if (!hasUsableDuration(video)) return;
      const time = timeAt(e.clientX);
      showTooltip(e.clientX, time);
      if (state.dragging) {
        state.dragTime = time;
        seek(time);
      }
    });

    const endDrag = (e) => {
      e.stopPropagation();
      if (!state.dragging) return;
      state.dragging = false;
      el.classList.remove('dragging');
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (e.type === 'pointerup') seek(timeAt(e.clientX));
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'touchstart', 'touchend']) {
      el.addEventListener(type, swallow);
    }

    root.appendChild(el);
    return state;
  }

  function hide(state) {
    if (state.el.classList.contains('show')) state.el.classList.remove('show', 'hover');
  }

  /** Draws a video's bar. Returns its rect and hover state, or null if hidden. */
  function render(video, state, dialog, blocked) {
    if (
      blocked ||
      !state.inView ||
      !hasUsableDuration(video) ||
      (dialog && !dialog.contains(video))
    ) {
      hide(state);
      return null;
    }

    const r = video.getBoundingClientRect();
    if (r.width < MIN_VIDEO_WIDTH || r.height < MIN_VIDEO_HEIGHT) {
      hide(state);
      return null;
    }

    const { el } = state;
    el.classList.add('show');
    el.style.width = `${r.width}px`;
    el.style.transform = `translate(${r.left}px, ${r.bottom - HIT_HEIGHT}px)`;

    const hovering =
      pointerX >= r.left && pointerX <= r.right && pointerY >= r.top && pointerY <= r.bottom;
    el.classList.toggle('hover', hovering);

    const duration = video.duration;
    const time = state.dragging ? state.dragTime : video.currentTime;
    const progress = clamp(time / duration, 0, 1);
    state.fill.style.transform = `scaleX(${progress})`;
    state.thumb.style.left = `${progress * 100}%`;
    state.buffer.style.transform = `scaleX(${clamp(bufferedEnd(video) / duration, 0, 1)})`;
    return { rect: r, hovering };
  }

  // ---- Frame loop (runs only while a tracked video is on screen) ----------

  function frame() {
    rafId = 0;
    const blocked = isStoriesPage();
    const dialog = blocked ? null : openDialog();
    let anyInView = false;
    let hovered = null; // { video, rect }
    let menuTarget = null;
    let mostVisible = null;
    let mostVisibleArea = 0;

    for (const [video, state] of bars) {
      const shown = render(video, state, dialog, blocked);
      if (state.inView) anyInView = true;
      if (!shown) continue;
      if (shown.hovering && !hovered) hovered = { video, rect: shown.rect };
      const r = shown.rect;
      const area =
        Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0)) *
        Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
      if (area > mostVisibleArea) {
        mostVisibleArea = area;
        mostVisible = video;
      }
      if (video === menu.video) menuTarget = { video, rect: shown.rect };
    }

    keyTarget = hovered ? hovered.video : mostVisible;

    // The gear follows the open menu's video, else the hovered video.
    if (menu.isOpen() && !menuTarget) menu.close();
    const target = menuTarget || hovered;
    if (target) {
      const mute = findMuteButton(target.video, target.rect);
      menu.place(target.video, target.rect, mute && mute.getBoundingClientRect());
    } else {
      menu.place(null);
    }

    if (anyInView) rafId = requestAnimationFrame(frame);
  }

  function kick() {
    if (!rafId) rafId = requestAnimationFrame(frame);
  }

  // ---- Tracking videos ----------------------------------------------------

  const intersection = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const state = bars.get(entry.target);
      if (state) state.inView = entry.isIntersecting;
    }
    kick();
  });

  function track(video) {
    if (bars.has(video)) return;
    bars.set(video, createBar(video));
    intersection.observe(video);
  }

  function untrack(video) {
    const state = bars.get(video);
    if (!state) return;
    intersection.unobserve(video);
    video.removeEventListener('seeked', state.onSeeked);
    video.removeEventListener('loadedmetadata', state.onSpeedEvent);
    video.removeEventListener('play', state.onSpeedEvent);
    if (menu.video === video) menu.close();
    state.el.remove();
    bars.delete(video);
  }

  const videos = document.getElementsByTagName('video'); // live collection

  function sync() {
    ensureHost();
    for (const video of bars.keys()) {
      if (!video.isConnected) untrack(video);
    }
    for (const video of videos) track(video);
    kick();
  }

  let syncQueued = false;
  const mutations = new MutationObserver(() => {
    if (syncQueued) return;
    syncQueued = true;
    setTimeout(() => {
      syncQueued = false;
      sync();
    }, 150);
  });
  mutations.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener(
    'pointermove',
    (e) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
    },
    { capture: true, passive: true }
  );
  document.documentElement.addEventListener('pointerleave', () => {
    pointerX = -1;
    pointerY = -1;
  });

  sync();
})();
