# Momentum links

- PC: http://localhost:5173 (the dev server listens on IPv6 `::1` only, so `127.0.0.1:5173` refuses; use `localhost`)
- Phone / iPad (Tailscale): https://elijahman.taileb0bc0.ts.net:5173 (existing `tailscale serve` mount to `localhost:5173`; leave it)
- QR for the Tailscale link: `qr-momentum-phone.png` (the Bestie distraction check only works on the PC, where Bestie runs)
- Start: double-click `C:\Users\elija\abbytro\momentum\start-momentum.cmd`, or `npm run dev` in `C:\Users\elija\abbytro\momentum` (listens on 127.0.0.1:5173 and lets `*.ts.net` through)
- Desktop app: the **Momentum** shortcut on the Desktop (and in the Start menu) opens `C:\Users\elija\abbytro\momentum\desktop\release\Momentum-win32-x64\Momentum.exe`. It serves the built app itself on `127.0.0.1:4173` (one of the addresses Bestie answers), needs no dev server, and keeps its own saved settings and history, separate from the browser's.
- Rebuild the desktop app after any code change: `node desktop/build.mjs` in the momentum folder (builds the web app, copies the Electron 43 runtime from Synaptic's node_modules, rebuilds the shortcuts). Code: `desktop/main.cjs`; icon: `desktop/make-icon.ps1`.
- Repo: https://github.com/elijahmanlockedin112/abbytro (branch `claude/momentum-focus-app-ha6qln`, app in `momentum/`)
- Tests: `npm test` · build: `npm run build`

## Bestie connection

- Momentum asks Bestie `GET http://127.0.0.1:47823/focus` every 1.5 s (Bestie's browser bridge port). Code: `src/focus/bestie.ts`; rules: `src/focus/judge.ts`; watcher: `src/ui/focusWatch.ts`.
- Bestie side: `Bridge.cs` `Focus()` and `Behavior.Now()` in `C:\Users\elija\Downloads\Bestie\src`. It answers only to these exact origins: `http://localhost:5173`, `http://127.0.0.1:5173`, `http://[::1]:5173`, the same three on `:4173` (vite preview) and `https://elijahman.taileb0bc0.ts.net:5173`. Any other page gets 403. Changing Momentum's port means adding it to `FocusPages` and rebuilding Bestie.
- Goal check: `POST http://127.0.0.1:47823/judge` with `{goal, app, site, title, deep}` returns `{ok, onTask, why, looked}` (`deep` lets Bestie read the page text or take a small screenshot; `looked` says which it used). Bestie code: `src\MomentumJudge.cs` (limits at the top). Momentum code: `src/focus/taskJudge.ts` (15 s dwell, 1 question a minute, 5 min back-off after a refusal). Remembered answers per goal live in this browser under `momentum.tasks.v1`.
- Settings → Trip → "Let Bestie judge distractions" turns it off (back to: leaving the page always pulls over).
