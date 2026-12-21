# CLAUDE.md

Brita Music: a Windows desktop player (Electron, React, TypeScript, Zustand, plain CSS, Vite via electron-vite) for the user's own music files. Music folders are added once; every folder directly inside one is a playlist.

## Commands

- `npm run dev`: run in development.
- `npm run build`: `tsc --noEmit` and `electron-vite build` into `out/`.
- `npm test`: unit tests (`node --test tests/*.test.ts`). Run files one by one with a `timeout` if it seems to hang.
- `npm run test:app`: build, then the self-driving Electron check `tests/app-check.cjs` (two starts). It drives the real app on generated songs in invisible windows that never take the keyboard, mouse or clipboard (`tests/quiet.cjs`, also for `test:updates` and `page-shots.cjs`), so it may run while Chris uses the PC (Chris, 2026-12-21: always test like this). `BRITA_VISIBLE=1` shows the windows; ask him before using it.
- `npm run test:updates`: update check against a fake local server.
- `npm run dist`: build the installer into `dist/` (never publishes). Never build it from a folder whose `node_modules` is a link (junction): 0.4.19 shipped without the packages `electron-updater` needs and did not start (2026-12-19). Packed checks must run on a copy of `app.asar` outside the project, or Node finds missing packages in the project's `node_modules`. Raise `version` in `package.json` first. Releases: `/release <version>`; Claude uploads the installer, `.blockmap` and `latest.yml` to the GitHub release `v<version>` after the tests pass.

## Layout

- `src/main/`: Electron main process (scanning, watching, tags, covers, media server with byte ranges, persistence, tray, mini player, taskbar buttons, drag and drop, updates).
- `src/preload/index.ts`: the `window.brita` bridge.
- `src/shared/`: types and choices used by both sides.
- `src/renderer/`: React UI. State lives in `src/renderer/src/store.ts` (Zustand); the mini player is a separate page (`mini.html`, `Mini.tsx`) that never loads the music code.
- `tests/`: unit tests and the app check.
- `build/`: installer icon.

## Rules

- The app only reads music files. It writes into a music folder only to create an empty playlist folder, to copy dropped songs or to save downloads (never overwriting). The one overwrite: "Download again" on the person's click replaces a file the app itself saved (its link is in `sources.json`), and only once the new file is complete (Chris, 2026-12-18).
- App data (library cache, favorites, history, settings, window and mini player position) goes in the app's own data folder, never in music folders.
- Files are served to the player only from folders the user added.
- Look: dark only, orange accent `#FF6F00`, square corners, Saira font bundled locally (no external hosts), Lucide icons. Tokens are in `src/renderer/src/styles/theme.css`.
- Small functions, early returns, no silent catches, no new dependencies without asking.
- Windows: write files as UTF-8 without BOM; check an Electron main-process API's signature in `electron.d.ts` before use (several return promises). `setThumbarButtons` must not get `flags: ['enabled']`.
- The app adds no `session.webRequest` listener of its own (an extension blocker then blocks nothing). Media is watched per tab through `webContents.debugger` (`mediaWatch.ts`); `waitForDebuggerOnStart: true` there froze a page with nested frames (2026-11-28).
- Testing the blocker (2026-11-29): use a host name like `shop.brita.test` (uBlock switches generic hiding off for localhost, and blocks names starting `ads.`), class names its lists really hold (`.AdSense`, `.ad-slot`), and wait over 20 s in a hidden window. A stand-in extension needs the app's shim added, and blocks only about a second after it is loaded.
- The app check's mini player line "always-on-top window" can fail from the PC's state (2026-11-28: a plain Electron window without app code was not on top either; cause unknown): test that with a blank window before blaming the code.
