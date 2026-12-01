# Project: Userscript Bundler

- Slub integration: `script-source.js` assembles per-script sources from the trusted manifest (including intentional symlinks) for a loopback-only read-only adapter on :3034; `bun run serve-sources` starts it without changing the existing :3033 control API.
- `bun run publish-public` sends only entries explicitly marked `public: true` (Amazon only), with a personal-endpoint rejection gate. Neither integration rewrites the canonical bundle.

## Overview
A tool for bundling userscripts, likely with a watcher and auto-bundling capabilities.

## Key Files
- `bundler.js`: Main bundling logic
- `watch-and-bundle.js`: Watcher for auto-bundling
- `userscripts/`: Source directory for userscripts
- `userscript_bundle.user.js`: The bundled output (canonical; `userscript_bundle.js` is only a legacy copy)

## Conventions
- **Conventions**: Added `showToast` utility for non-blocking notifications; Uses `mv` instead of `rm` for recovery.
- **Bundling**: `userscript_bundle.user.js` is loaded via `file://` @require in Tampermonkey. Never point the master at `userscript_bundle.js` (gitignored, can vanish).
  - **Error Reporting**: Replaced invasive notification popups (`GM_notification`) with a custom on-screen pulsing red dot at the bottom-right of the viewport. Hovering over it shows error counts and details; clicking it copies all accumulated stack traces to the clipboard with visual confirmation; double-clicking dismisses the dot.
  - **Feature**: `bundler.js` extracts all `@grant` and `@run-at` headers automatically; instructions are printed to the console.
  - **Fix**: Scripts with `@run-at document-start` now execute immediately upon bundle load rather than waiting for `DOMContentLoaded`. This ensures menu commands and early page modifications (like the Gemini timestamp script) work correctly.
  - **Gemini**: Automatically syncs the tab title with the current conversation thread title using `MutationObserver`. Table rendering relies on Gemini's native container-query-based layout (`.table-content`, `@container chat-area`); avoid artificial horizontal breakout wrappers or ancestor overflow overrides which shift tables off-screen.
- **Sync**: the legacy copy `userscript_bundle.js` is strictly ignored and untracked to prevent build artifacts in Git.
- YouTube Master Script features: Refresh on unavailable, toggle thumbnails, remove members-only (enhanced for sidebar), hide shorts, hide low view videos (<1k), get transcript button (observer-driven container/readiness waits, internal data and DOM extraction, plus scroll-sweep fallback), search exclusion, max quality, ignore number keys (seeking), and **URL parameter-driven Highlight Reel engine** (supports `?highlights=...`, `&reel=...`, timestamp intervals, labels, JSON/Base64, scrubber heatmaps, auto-skipping, and right-click to copy shareable highlight URLs).
- **Perplexity**: Rate limit display implementation must wait for `document.body` and handle SPA re-renders via `MutationObserver` to ensure reliable injection when running at `@run-at document-start`. Also uses a generalized robust detection system to automatically hide promotional upsell banners (including "Try Computer", "Upgrade to Max", "Upgrade now", "Try this answer with", and their outer layout wrappers) without breaking React virtual DOM reconciliation, and automatically focuses the input field when a new thread is created.
- TorrentMac script: Removes fake "Download Now" buttons by text content.
- **Online Learning BC / StudyForge**: YouTube Fullscreen Fix. Uses a "Keymaster + UI" cross-frame messaging architecture to bypass D2L's nested iframe permission restrictions. Includes an 'F' key shortcut.
- **Universal YouTube Fullscreen Unblocker**: Restores fullscreen for embeds on mobile/desktop.
- **D2L Image Downloader**: Downloads images from `.d2l-html-block-rendered` and StudyForge containers. Includes a compact (expanding) UI, support for cross-frame image discovery/downloading via selection menu, and iframe highlighting on hover. Optimized for performance with `TreeWalker`.
- **ContentConnections Enhancements**: Hides whiteboard/menu, adds "Yes (Show Sol.)" and "No (Skip Sol.)" buttons, and automates next steps based on correctness choice. Includes a **Canvas Capture Automation** (triggered by `Opt+D` on PlayerView pages) to automatically seek and download slides as images, and a **Proper Dark Mode** (canvas inversion, iframe background overrides, general CSS theme, and image inversion for consistency). Includes enhanced practice UI buttons and layout fixes for media controls. **Fixed lesson indexing and implemented recursive lesson capture (auto-advancing to the next lesson until unit completion).**
- **Forbes Paywall Bypass**: Removes article modals and backdrops, and restores scrolling on forbes.com to bypass paywall.
- **Territorial & Land Acknowledgements Stripper**: Automatically detects and strips territorial and land acknowledgement banners, footers, sections, and callouts across all websites (`*://*/*`) using instant preemptive CSS injection (zero FOUC) and intelligent DOM/heading analysis with false-positive protection for news articles.
- **DOM Action Recorder & Automation Generator**: Cross-domain, multi-page DOM action recorder that survives page loads, full form submissions, and redirects across different origins via `GM_getValue`/`GM_setValue`. Captures debounced inputs, clicks, dropdowns, navigation, and keypresses with multi-strategy locators (`data-testid`, name, semantic id, label, cssPath, xpath), a floating draggable HUD (`Alt+Shift+R`), and 1-click export to runnable Playwright/Puppeteer automation scripts.
- **Amazon Brand Allowlist & Product Filter**: 4-tier allowlist brand verification engine and keyword filter across global Amazon domains (`.com`, `.ca`, `.co.uk`, etc.). Integrates 24h cached remote allowlist sync (Chris Mosley community list + seed list), structural on-page signals (Brand Store `/stores/` links, Sold/Ships by Amazon, Choice/Best Seller badges), linguistic heuristics (detects spam ALL-CAPS 5-9 letter strings, verifies Title Case vowel ratios and corporate suffixes), local user whitelist overrides with an in-page floating control panel, live stats, hard-hide/soft-dim toggles, 1-click whitelist buttons on search cards, a **1-click Show All Items toggle button** in the top search bar and zero-results banner, an **automated next-page pagination engine** with countdown notice, cancel button, and 10-hop safety guard when filtering yields 0 products on a page, **flexible hyphen/space/punctuation delimiter matching** (`pull-out` matches `Pull Out` / `pullout`), **comma-separated multi-term support in 'Require'** (`dual, step`), **sponsored banner (`.AdHolder`) filtering**, and **accurate keyword vs brand breakdown stats in the UI**.

## YouTube Filler Skipper (lives across TWO repos — don't duplicate)
- Front end: "Skip filler" toggle in `youtube-master.user.js` section 8b (button next to "Highlight reel" under the video; dot = off/analyzing/on/error, tooltip has details). Auto-runs on every watch page incl. playlists/SPA nav when on.
- AI back end: `POST https://yt.mattmurphy.ca/api/skip` in `~/projects/yt-highlight-reel` (`api/skip.js`). Called with page `fetch` (CORS works from youtube.com), falling back to `gm.xmlHttpRequest` (needs `@connect yt.mattmurphy.ca` in the installed loader).
- Transcript: fetched headlessly via `youtubei/v1/get_panel` with `panelId: PAmodern_transcript_view` and params built from the video ID (`transcriptPanelParams`); no transcript panel opens. Works logged in and out (checked 2026-10-20).
- Skips are inverted into keep-segments and loaded into the highlight reel engine with `_reelMode = "filler"`; filler spans draw light blue on the scrubber; toast "Skipped recap, 0:42–1:30" with "Go back" (re-allows that span). URL `?highlights=` reels take priority.
- GM storage: `yt_filler_enabled`, `yt_filler_taste` (empty = default), `yt_filler_cache` (videoId → {taste hash, skips}; max 300; re-runs only if taste changes). Menu commands: edit taste notes, re-analyze this video.
- Pure helpers sit between `// <filler-core>` markers; `test/youtube-filler.test.js` evaluates that block directly.
- TODO (later): local video files.
