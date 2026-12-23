// Packages Momentum as a Windows desktop app, with no downloads and no installer tools:
//   1. builds the web app (vite build)
//   2. copies an installed Electron runtime and renames electron.exe to Momentum.exe
//   3. drops main.cjs, the icon and the built web app into resources/app
//   4. (optional) stamps the icon and name into the exe if rcedit is on this machine
//   5. puts a Momentum shortcut on the Desktop
// Run: node desktop/build.mjs   (from the momentum folder)
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = join(here, 'release', 'Momentum-win32-x64');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status})`);
}

// 1. web app
console.log('1/5 building the web app');
run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: root, shell: true });

// 2. an Electron runtime that is already on this machine
const coding = join(homedir(), 'Downloads', 'Coding Projects');
const candidates = [
  process.env.ELECTRON_DIST,
  join(coding, 'Synaptic', 'node_modules', 'electron', 'dist'),
  join(coding, 'Vibe Code Central', 'node_modules', 'electron', 'dist'),
  join(root, 'node_modules', 'electron', 'dist'),
].filter(Boolean);
const dist = candidates.find((d) => existsSync(join(d, 'electron.exe')));
if (!dist) throw new Error('No Electron runtime found. Set ELECTRON_DIST to a folder that contains electron.exe.');
console.log(`2/5 copying the Electron runtime from ${dist}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(dirname(out), { recursive: true });
cpSync(dist, out, { recursive: true });
renameSync(join(out, 'electron.exe'), join(out, 'Momentum.exe'));
rmSync(join(out, 'resources', 'default_app.asar'), { force: true });

// 3. the app itself
console.log('3/5 adding Momentum');
const app = join(out, 'resources', 'app');
mkdirSync(app, { recursive: true });
for (const f of ['main.cjs', 'icon.png', 'icon.ico']) cpSync(join(here, f), join(app, f));
cpSync(join(root, 'dist'), join(app, 'dist'), { recursive: true });
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'momentum', productName: 'Momentum', version: pkg.version, main: 'main.cjs' }, null, 2));

// 4. icon and name inside the exe, if rcedit is around (electron-builder keeps a copy in its cache)
console.log('4/5 stamping the icon');
const cache = join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign');
let rcedit = null;
if (existsSync(cache)) {
  for (const d of readdirSync(cache)) {
    const p = join(cache, d, 'rcedit-x64.exe');
    if (existsSync(p)) rcedit = p;
  }
}
if (rcedit) {
  const r = spawnSync(
    rcedit,
    [
      join(out, 'Momentum.exe'),
      '--set-icon', join(here, 'icon.ico'),
      '--set-version-string', 'ProductName', 'Momentum',
      '--set-version-string', 'FileDescription', 'Momentum',
      '--set-version-string', 'InternalName', 'Momentum',
      '--set-version-string', 'OriginalFilename', 'Momentum.exe',
    ],
    { stdio: 'inherit' },
  );
  console.log(r.status === 0 ? '   icon stamped into Momentum.exe' : '   rcedit failed; the shortcut and the window still use the icon');
} else {
  console.log('   rcedit not found; the Desktop shortcut and the window still use the icon');
}

// 5. Desktop shortcut
console.log('5/5 Desktop shortcut');
run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'make-shortcut.ps1'), '-Exe', join(out, 'Momentum.exe'), '-Icon', join(here, 'icon.ico')]);
console.log(`\nDone. ${join(out, 'Momentum.exe')}`);
