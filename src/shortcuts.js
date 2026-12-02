/*
 * Instagram Video Scrubber — keyboard shortcuts.
 *
 * Exposes `globalThis.IGScrubberShortcuts` to content.js (isolated world, so
 * invisible to Instagram's page). YouTube-style keys act on the target video
 * that content.js picks (hovered, else the most visible one). Shift+? shows
 * a help popup. Changes you can't otherwise see (speed, jumps) flash a small
 * feedback pill on the video.
 */
(() => {
  'use strict';

  if (globalThis.IGScrubberShortcuts) return;

  const JUMP_SECONDS = 10;
  const FRAME_SECONDS = 1 / 30; // Instagram encodes at ~30fps; browsers don't expose frame rate
  const TOAST_MS = 600;

  const SECTIONS = [
    {
      title: 'Playback',
      rows: [
        ['Toggle play/pause', 'k'],
        ['Rewind 10 seconds', 'j'],
        ['Fast forward 10 seconds', 'l'],
        ['Previous frame (while paused)', ','],
        ['Next frame (while paused)', '.'],
        ['Decrease playback rate', '< (SHIFT+,)'],
        ['Increase playback rate', '> (SHIFT+.)'],
        ['Seek to specific point in the video (7 advances to 70% of duration)', '0..9'],
      ],
    },
    {
      title: 'General',
      rows: [['Toggle mute', 'm']],
    },
  ];

  const STYLES = `
    .toast {
      position: fixed;
      left: 0;
      top: 0;
      z-index: 5;
      padding: 8px 14px;
      border-radius: 18px;
      background: rgba(0, 0, 0, 0.6);
      color: #fff;
      font: 600 15px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      transition: opacity 150ms ease;
    }
    .toast.show { opacity: 1; transition: none; }

    .help-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
      background: rgba(0, 0, 0, 0.5);
      pointer-events: auto;
    }
    .help-backdrop.open { display: flex; }

    .help {
      width: min(900px, 100%);
      max-height: 100%;
      overflow: auto;
      box-sizing: border-box;
      padding: 24px 20px 16px;
      border-radius: 12px;
      background: #212121;
      color: #fff;
      box-shadow: 0 8px 40px rgba(0, 0, 0, 0.5);
      font: 400 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .help h2 {
      margin: 0 0 32px 6px;
      font-size: 20px;
      font-weight: 700;
    }
    .help-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0 24px;
      align-items: start;
    }
    @media (max-width: 760px) {
      .help-cols { grid-template-columns: 1fr; gap: 24px; }
    }
    .help h3 {
      margin: 0;
      padding: 0 6px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      color: #aaa;
      font-size: 12px;
      font-weight: 500;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    .help-row {
      display: grid;
      grid-template-columns: 1fr 9.5em;
      gap: 16px;
      align-items: center;
      min-height: 28px;
      padding: 6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }
    .help-label { color: #ddd; }
    .help-key {
      color: #fff;
      font: 400 14px/1.4 ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", monospace;
      white-space: pre;
    }
    .help-footer {
      display: flex;
      justify-content: flex-end;
      margin-top: 24px;
    }
    .dismiss {
      all: unset;
      padding: 6px 4px;
      border-radius: 4px;
      color: #3ea6ff;
      font-weight: 500;
      cursor: pointer;
    }
    .dismiss:focus-visible { outline: 2px solid #3ea6ff; outline-offset: 2px; }
  `;

  const escapeHtml = (s) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /** True when the key press is text entry (comment box, DM, search...). */
  function isTyping(e) {
    const el = e.composedPath()[0];
    if (!(el instanceof Element)) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    if (el.tagName === 'INPUT') {
      return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']
        .includes(el.type);
    }
    return false;
  }

  /**
   * @param {ShadowRoot} root
   * @param {{
   *   getTargetVideo: () => HTMLVideoElement | null,
   *   speed: { get(): number, set(v: number): void },
   *   speedStep: number,
   *   toggleMute: (video: HTMLVideoElement) => void,
   *   togglePlay: (video: HTMLVideoElement) => void,
   * }} options
   */
  function createShortcuts(root, { getTargetVideo, speed, speedStep, toggleMute, togglePlay }) {
    const style = document.createElement('style');
    style.textContent = STYLES;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('aria-live', 'polite');

    const backdrop = document.createElement('div');
    backdrop.className = 'help-backdrop';
    backdrop.innerHTML = `
      <div class="help" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <h2 id="help-title">Keyboard shortcuts</h2>
        <div class="help-cols">
          ${SECTIONS.map(
            (section) => `
            <section>
              <h3>${section.title}</h3>
              ${section.rows
                .map(
                  ([label, key]) =>
                    `<div class="help-row"><span class="help-label">${escapeHtml(label)}</span>` +
                    `<span class="help-key">${escapeHtml(key)}</span></div>`
                )
                .join('')}
            </section>`
          ).join('')}
        </div>
        <div class="help-footer"><button class="dismiss">Dismiss</button></div>
      </div>`;
    const dismiss = backdrop.querySelector('.dismiss');

    root.append(style, toast, backdrop);

    // ---- Feedback pill

    let toastTimer = 0;
    function showToast(video, text) {
      const r = video.getBoundingClientRect();
      toast.textContent = text;
      toast.style.transform =
        `translate(${r.left + r.width / 2}px, ${r.top + r.height / 2}px) translate(-50%, -50%)`;
      toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('show'), TOAST_MS);
    }

    // ---- Help popup

    let helpOpen = false;
    let restoreFocus = null;

    function openHelp() {
      helpOpen = true;
      restoreFocus = document.activeElement;
      backdrop.classList.add('open');
      dismiss.focus({ preventScroll: true });
    }

    function closeHelp() {
      if (!helpOpen) return;
      helpOpen = false;
      backdrop.classList.remove('open');
      if (restoreFocus && restoreFocus.isConnected && restoreFocus.focus) {
        restoreFocus.focus({ preventScroll: true });
      }
      restoreFocus = null;
    }

    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel']) {
      backdrop.addEventListener(type, (e) => e.stopPropagation());
    }
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeHelp();
    });
    dismiss.addEventListener('click', closeHelp);
    // Keep Tab inside the popup (Dismiss is its only control).
    backdrop.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        dismiss.focus({ preventScroll: true });
      }
    });

    // ---- Actions

    const seekTo = (video, time) => {
      video.currentTime = Math.min(Math.max(time, 0), video.duration);
    };
    const hasDuration = (video) => Number.isFinite(video.duration) && video.duration > 0;

    /** Runs a shortcut. Returns true if the key was handled. */
    function run(key, repeat) {
      if (key === '?') {
        if (!repeat) (helpOpen ? closeHelp : openHelp)();
        return true;
      }
      if (helpOpen) {
        if (key === 'Escape') {
          closeHelp();
          return true;
        }
        return false;
      }

      const video = getTargetVideo();
      if (!video) return false;

      switch (key) {
        case 'k':
          if (!repeat) togglePlay(video);
          return true;
        case 'm':
          if (!repeat) toggleMute(video);
          return true;
        case 'j':
        case 'l': {
          if (!hasDuration(video)) return false;
          const delta = key === 'l' ? JUMP_SECONDS : -JUMP_SECONDS;
          seekTo(video, video.currentTime + delta);
          showToast(video, key === 'l' ? `+${JUMP_SECONDS}s` : `−${JUMP_SECONDS}s`);
          return true;
        }
        case ',':
        case '.':
          if (!video.paused) return false; // like YouTube: frame step only while paused
          seekTo(video, video.currentTime + (key === '.' ? FRAME_SECONDS : -FRAME_SECONDS));
          return true;
        case '<':
        case '>':
          speed.set(speed.get() + (key === '>' ? speedStep : -speedStep));
          showToast(video, `${speed.get()}x`);
          return true;
      }

      if (/^[0-9]$/.test(key)) {
        if (!hasDuration(video)) return false;
        const pct = Number(key) * 10;
        seekTo(video, (video.duration * pct) / 100);
        showToast(video, `${pct}%`);
        return true;
      }
      return false;
    }

    window.addEventListener(
      'keydown',
      (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || isTyping(e)) return;
        // Letters and digits only count without Shift (Shift+K is not k);
        // Caps Lock still works.
        let key = e.key;
        if (key.length === 1 && /[a-z0-9]/i.test(key)) {
          if (e.shiftKey) return;
          key = key.toLowerCase();
        }
        if (run(key, e.repeat)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );

    return { isHelpOpen: () => helpOpen };
  }

  globalThis.IGScrubberShortcuts = { createShortcuts };
})();
