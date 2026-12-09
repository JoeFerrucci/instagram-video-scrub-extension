# Instagram Video Scrubber

A Chrome extension that adds a draggable seek bar and playback speed control to videos on Instagram web. Instagram's site has no way to jump to a point in a video or Reel, or to change its speed; this adds both.

## Get it on the Chrome Web Store

<p align="center">
  <a href="https://chromewebstore.google.com/detail/instagram-video-scrubber/fepokinlkaljihkhiipokadejomclaag"><img src="store-assets/1-scrub.png" width="720" alt="Instagram Video Scrubber: seek bar on an Instagram video" /></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/instagram-video-scrubber/fepokinlkaljihkhiipokadejomclaag"><img src="https://img.shields.io/badge/Add%20to%20Chrome-Free-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Add to Chrome, free" /></a>
  <a href="https://chromewebstore.google.com/detail/instagram-video-scrubber/fepokinlkaljihkhiipokadejomclaag"><img src="https://img.shields.io/chrome-web-store/v/fepokinlkaljihkhiipokadejomclaag?style=for-the-badge&label=Chrome%20Web%20Store&color=34A853" alt="Chrome Web Store version" /></a>
</p>

<p align="center">
  One click to install, updates automatically. Free, no account, and nothing leaves your browser.
</p>

## Features

- Works on feed videos, Reels, and videos in post modals
- Drag or click anywhere on the bar to seek
- Hover the bar to preview the time at the pointer
- Shows how much of the video has buffered
- Play/pause button next to the gear
- Playback speed from 0.25x to 4x (gear button next to the mute button), remembered across videos and visits
- YouTube-style keyboard shortcuts (press `?` to see them)
- No network requests, no data collection

## Install

The easiest way is the [Chrome Web Store](https://chromewebstore.google.com/detail/instagram-video-scrubber/fepokinlkaljihkhiipokadejomclaag). To install from source instead:

1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the repo folder (the one containing `manifest.json`).
4. Open or reload [instagram.com](https://www.instagram.com).

Works in other Chromium browsers (Edge, Brave, Arc) the same way.

## Usage

A thin progress line sits along the bottom edge of each video. Hover the video to make it thicker, then drag or click it to seek. Clicking the bar doesn't pause or mute the video.

Hovering a video also shows a play/pause button just left of the gear.

To change speed, hover a video and click the gear next to the mute button, then **Playback speed**. Use the slider, the **-**/**+** buttons (0.25x steps), or a preset. The speed applies to every video and is remembered.

## Keyboard shortcuts

Shortcuts act on the video under the pointer, or else the most visible video on screen. They're ignored while you're typing (comments, messages, search).

| Key | Action |
|---|---|
| `k` | Toggle play/pause |
| `j` | Rewind 10 seconds |
| `l` | Fast forward 10 seconds |
| `,` | Previous frame (while paused) |
| `.` | Next frame (while paused) |
| `<` (Shift+,) | Decrease playback rate |
| `>` (Shift+.) | Increase playback rate |
| `0`..`9` | Seek to that tenth of the video (`7` jumps to 70%) |
| `m` | Toggle mute |
| `?` (Shift+/) | Show these shortcuts |

## Permissions

- `storage`: saves your playback speed locally in Chrome. Nothing leaves your browser.

## Limitations

- Stories are not supported and always play at 1x (Instagram's story timer runs independently of the video).
- The gear lines up with Instagram's mute button by finding its "Audio" label, which is in English. In other languages it sits at a fixed spot near the bottom-right corner.
- Instagram changes its markup often. The extension only relies on standard `<video>` elements and `[role="dialog"]` for modals, but if something breaks, please open an issue.

## How it works

The content script (`src/content.js`) finds every `<video>` on the page and draws a bar for each in an overlay layer attached outside Instagram's React tree (in a Shadow DOM, so styles don't clash). Each bar is positioned over its video's bottom edge every animation frame while the video is on screen; the loop stops when no videos are visible. Seeking sets `video.currentTime` directly. `src/speed.js` provides the speed setting and the gear menu, drawn in the same overlay; speed is applied with `video.playbackRate`.

No build step: edit the files and click the reload icon on `chrome://extensions`.

## Development

- `src/content.js`: video tracking, overlay, and scrub bar
- `src/speed.js`: playback speed setting and gear menu
- `src/shortcuts.js`: keyboard shortcuts, feedback pill, and shortcuts popup
- `manifest.json`: Manifest V3 config
- `scripts/make-icons.py`: regenerates `icons/` (standard-library Python only: `python3 scripts/make-icons.py`)

Pull requests welcome.

## License

[MIT](LICENSE)

Not affiliated with or endorsed by Instagram or Meta.
