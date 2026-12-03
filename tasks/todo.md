# Play/pause button next to the gear

- [x] speed.js: `.play` button (same blurred circle as the gear), 8px left of it, shown/hidden with it; icon + aria-label follow `video.paused` every frame
- [x] content.js: pass `togglePlay` to createMenu (same path as `k`: Instagram's play layer, then media API fallback)
- [x] README
- [x] Verify: mock-page Playwright test

## Review
- Mock-page E2E 14/14 (unpacked extension): hidden until hover; 8px left of gear on the same row; Pause/Play icon + label track state; click pauses and plays, stays paused past the 500ms guard; `k` updates the icon; no clicks leak to the page; works with the speed menu open; hides when the pointer leaves; no console errors.
- Not yet checked on real Instagram.

---

# Keyboard shortcuts + Shift+? help (v1.2)

- [x] src/shortcuts.js: key handler (k, j/l, ,/. while paused, </>, 0..9, m, ?), editable/modifier guards
- [x] Feedback pill (speed, ±10s, %), help popup (YouTube-style, Dismiss/Escape/?/backdrop)
- [x] content.js: target video (hovered, else most visible), toggleMute via Instagram's button
- [x] manifest (script order, 1.2.0), README shortcuts table
- [x] Verify: mock-page Playwright tests + popup screenshot
- [x] Verify: real Instagram (play overlay sync, mute icon, seeks)

## Review (v1.2)
- Mock-page E2E: shortcuts 28/28 (target selection hovered > most visible, k/j/l/,/./</>/0-9/m, clamping, frame step only while paused, typing + modifier guards, handled keys hidden from page, popup open/close paths + focus, Reels-style role=button play layer), speed 27/27, scrub 14/14 regression.
- Real Instagram (Reels, real key presses via DevTools): k pause/resume with Instagram's play icon in sync; 7 → 70%; l/j ±10s with pill; > / < change all videos' rate (restored to 1x); ? popup matches the YouTube reference; Escape closes; no console errors.
- Findings fixed during real-site testing:
  - Instagram keeps its own play-icon state on Reels; media-API pause left it wrong. k now clicks Instagram's role=button play layer when one is at the video's center (Reels), else uses the media API (feed: clicking opens the Reel; modal: no button, API stays in sync). Hit-test uses the center of the on-screen part.
  - Mute button lookup only climbed 6 ancestors; Reels nests it 7 above the video's parent, so m fell back to video.muted and Instagram's icon desynced (gear alignment only matched by coincidence with the fallback offset). Raised to 10; verified in-page that the lookup finds it and clicking flips Instagram's icon. Not yet re-run with the extension reloaded.
- Per your direction (function first, no delay, Instagram UI sync second): k and m decide the target state, click Instagram's control (synchronous today, measured on real Reels), check immediately and set it via the media API in the same keypress if needed. A 500ms guard re-applies the state if Instagram changes it late, and stands down on any user input (click, key, wheel, touch). Tests: broken controls toggle immediately and stay; slow Instagram control is corrected; user scroll after k isn't overridden; double k/m are no-ops (shortcuts 37/37).
- "Could not get extension for the object" console errors seen on a fresh tab: stack is entirely Instagram's bundles + React DevTools hook; fresh feed load/scroll and synthetic events on our overlay produced 0. Treated as Instagram's own logging.

---

# Playback speed menu (v1.1, committed d135b4a)

- [x] src/speed.js: speed store (chrome.storage.local, cross-tab sync) + gear/menu UI
- [x] Gear: IG-style blurred circle left of mute button (fallback offset), shows on hover / while open
- [x] Main view row ("Playback speed · Normal ›") with hover highlight
- [x] Speed view: readout, −/slider/+ (0.25–4, step 0.25), chips 1.0/1.25/1.5/2.0/3.0 + "Normal"
- [x] Animated view transition (size + slide), reduced-motion respected
- [x] Close: gear toggle, Escape, outside click (on-video click swallowed), video leaves screen
- [x] content.js: apply speed to all videos (1x on /stories/), integrate placement in frame loop
- [x] manifest: storage permission, script order, version 1.1.0; README
- [x] Verify: mock-page Playwright tests + screenshots
- [x] Verify: real Instagram (user-verified after reloading the extension)

## Review (v1.1)
- Mock-page E2E 27/27 (real unpacked extension): gear hover show/hide and 8px-left-of-mute alignment; menu open/anchor; row hover highlight; animated slide + resize to speed view; chips, +/− (clamped 0.25–4, disabled at limits), slider click/drag/keys snap to 0.25; back button; Escape closes without reaching the page; click on video closes without pausing; scrubbing works with menu open; outside click closes; new videos get saved speed; stories forced to 1x; speed persists across reload; panel clamps to narrow video; no console errors.
- Real Instagram: DevTools MCP can't open chrome://extensions to reload the extension; user reloaded it and confirmed it works.

---

# Instagram Video Scrubber v1 (committed 34c8bbe)

- [x] manifest.json (MV3, content script on instagram.com, no permissions)
- [x] src/content.js (overlay layer, video tracking, scrub bar, drag/click seek)
- [x] Skip Stories (`/stories/` pages) — not in v1
- [x] Icons + scripts/make-icons.py
- [x] README.md, LICENSE (MIT), .gitignore
- [x] Verify: syntax check, manifest parse
- [x] Verify: mock Instagram page with unpacked extension loaded in Chromium (Playwright) — 14/14
- [x] Verify: real instagram.com (feed, Reels, post modal) via Chrome DevTools MCP

## Review
- Mock-page E2E (extension loaded for real, page served at www.instagram.com via request interception): bar injects and aligns to the video's bottom edge, drag and click seek correctly, no pause/mute toggle, zero clicks/pointerdowns leak to page or document listeners, clicks on the video itself still reach Instagram, modal shows only its own bar, bars follow scroll, removed videos clean up, no bars on /stories/, no console errors.
- Added a subtle shadow to the track after screenshots showed the thin bar vanishing over white video.
- Real instagram.com (installed extension, logged-in Chrome):
  - Reels: bar pinned to video bottom; hit-test confirms our bar is topmost across its full width (Instagram's tap overlay doesn't cover it); seeks to 25%/50%/30% landed exactly on Instagram's MSE blob video (readyState 4); seek during playback held and playback continued; no pause/mute/URL change.
  - Feed: bar aligned to the in-view feed video only.
  - Post modal (`[role="dialog"]` confirmed in Instagram's DOM): only the modal video's bar shows; seek to 60% worked; clicking the bar didn't close the modal; Escape restores the feed bar and cleans up the modal's bar.
  - No console errors or warnings on either tab.
- Pointer input on the real site was synthetic (DevTools MCP has no coordinate-based mouse), dispatched on the bar itself; hit-testing was verified separately with `elementFromPoint`. Real mouse drag was covered by the Playwright mock-page run.
