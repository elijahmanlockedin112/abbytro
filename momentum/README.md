# Momentum

A focus app that recreates the "working in a car" effect: motion at the edges of your vision, a steady road or rail sound, a trip toward a destination, and a little friction against stopping halfway.

Phase 1 (MVP). Vite + TypeScript, no framework, no backend. Settings and history stay in `localStorage`.

## Run

```bash
cd momentum
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (journey clock, speed model, settings)
npm run build      # typecheck + production build into dist/
```

## Desktop app (Windows)

`node desktop/build.mjs` packages Momentum as `desktop/release/Momentum-win32-x64/Momentum.exe` and puts a **Momentum** shortcut on the Desktop and in the Start menu. It is an Electron shell (`desktop/main.cjs`) that serves the built app on `127.0.0.1:4173`, so Bestie recognises it. The window remembers its size, keeps the trip clock and sound running while you work in other windows, starts sound without a click, and asks before closing mid-trip. F11 is full screen. It reuses an Electron runtime already on the machine (no download).

## What it does

- **Peripheral flow.** A full-screen canvas sits behind a static centre panel. Motion is drawn only in the outer band (18% per side by default, 10% on phones). It is hard-clipped out of the centre and faded with a CSS mask. Themes: night road, train window (parallax), starfield. Settings has sliders for speed, density, opacity and edge width.
- **Journey timer.** Pick a route preset (e.g. Kyoto → Osaka, 40 min) or a custom trip. Progress shows as a route with stops and a moving vehicle. Trips longer than 50 min are split into equal legs with 5-minute rest stops between them (both numbers can be changed). An arrival screen sums up the trip.
- **Ambient audio.** Procedural brown-noise road, rail rumble with joint clacks, or a deep-space drone, plus occasional passing whooshes. Pitch, filter and level follow the visual speed. Volume, mute (`M`), and a choice of sound or "match theme".
- **Pull over.** Leaving the tab (or the window, in strict mode) makes the vehicle coast down. If you're still away 2.5 s later, that's a pull-over: the trip clock stops and you get a gentle "Resume trip?" prompt when you return. Pull-overs are counted per trip. A reload or closed tab resumes in the pulled-over state.
- **Goal.** Setup asks what you are working on. For the length of the trip, only things that match it count as work: email and chat are off task unless the goal is email, a video is a distraction unless its title matches the goal or it is study material. Leave it empty and pages are judged by type alone.
- **Bestie.** With Bestie running on the same PC (and its browser extension connected), leaving the page is judged by what you moved to. Free rules decide first (goal words, Bestie's category for the page). Only a page they cannot place is sent to Claude Haiku through Bestie, after it has been in front for 15 s, at most once a minute, remembered per goal so the same page is never asked twice, and capped by Bestie (40 an hour, 300 a day, the monthly credit cap, every call in the spend ledger as feature `momentum`). If Bestie cannot ask, the free rules carry on. Video, social and games pull you over after about 2.5 s, other things that are not your goal after 20 s, unplaced pages after 5 min. A short glance is forgiven. If Bestie is not running or the setting is off, any leaving counts, as before. The trip screen shows what Bestie sees. Details in `LINKS.md`.
- **Looking inside.** With a goal set, the page decides, not its name. Anything that is not clearly work or clearly yours (video, social, chat, AI chats, docs, apps) shows "looking at what's on …" for a moment while Bestie reads it: the start and end of the page text (through its browser extension) and a screenshot of just that window, for browser tabs and any other app. So ChatGPT open to help with your goal counts as work, a cat video does not, and a chemistry lesson with a silly title does. The trip screen then says what it saw, for example "essay draft (looked at page text and screen)". It asks only after a page has been in front for 8 s, at most once a minute, and the answer is reused for 20 minutes. Settings → Trip turns this off (then video, social and chat are judged by type). Pages that look like banking, sign-in, payment, password or health are never read, and private windows are skipped.
- **Sound.** Built to be heard under music without being loud: a mid-range road roar and tyre hiss (not just deep rumble), plus a soft tu-dum as the tyres cross road seams, about once a second at cruise. Measured offline at the default volume: about -25 dBFS average, seam peaks about -10 dBFS. The volume slider is a gentler curve than before. If the page reloaded and the browser blocks sound, the trip screen shows "Sound is paused. Click to turn it on".
- **Zoning out.** If Bestie sees no keys or mouse for 4 minutes (8 while you read, never during a study video), the trip pulls over, even if you are still on the page.
- **While driving** there is no block in the middle: the road fills the screen and a small readout (time left, goal, what Bestie sees, Pull over / End trip) sits in the top-left corner.
- **Why it pulled over.** The pulled-over card says why, and every pull-over is logged in this browser under `momentum.pulls.v1` (newest first). A reload that comes straight back (refresh, or the dev server swapping in new code) keeps driving; only a page closed for 20 s or more counts as a pull-over. If Bestie drops out for a moment (a restart, a slow answer) the last answer is used for 90 s before falling back to plain tab focus.
- **Reduced motion.** With `prefers-reduced-motion`, trips are audio-only by default, with a one-click opt-in.
- **Low CPU.** DPR is capped at 1 and frames at 60 fps. The render loop sleeps when the vehicle is stopped or the tab is hidden. After 20 s stopped, audio fades out and the AudioContext is suspended.

## Layout

```
src/
  engine/          Standalone motion engine (no app imports, no storage)
    FlowEngine.ts  canvas loop, edge clip + mask, DPR/fps caps, sleep when idle
    speed.ts       clock-based SpeedModel (valid while not rendering)
    themes/        road.ts, train.ts, stars.ts (+ registry)
  audio/           AmbientAudio + voices; follows any SpeedSource (e.g. FlowEngine)
  journey/         routes.ts presets, journey.ts pure trip state machine
  storage/         settings, session history, active-trip snapshot
  ui/              app controller, views, route bar, focus watcher, sheets
test/              vitest unit tests
```

## Motion engine API

`src/engine` has no dependencies, so it can be lifted into a browser extension, a VS Code webview or another app.

```ts
import { FlowEngine } from './engine';

const flow = new FlowEngine(canvas, { theme: 'road', density: 0.6, opacity: 0.85, edge: 0.18 });
flow.start();
flow.setThrottle(1, 3);        // accelerate to cruise over 3 s
flow.setThrottle(0, 2.5);      // coast to a stop (rendering then sleeps)
flow.setOptions({ theme: 'stars', speed: 1.5 });
flow.onSpeedChange((ramp) => { /* drive audio, haptics… */ });
flow.velocity;                 // current normalised speed, even while hidden
flow.destroy();
```

Custom themes implement `Theme` (`resize`, `setDensity`, `update`, `draw`) and are passed as a factory: `{ theme: (density) => myTheme }`.

## Storage keys

`momentum.settings.v1`, `momentum.history.v1` (newest first, capped at 500), and `momentum.active.v1` (the trip in progress). History can be exported as JSON from the History sheet.
