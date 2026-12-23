// Momentum as a desktop app: a small Electron shell around the built web app.
//
// The app is served from 127.0.0.1:4173 by a tiny static server inside this process (not file://),
// because Bestie only answers pages on its allow-list of origins and 127.0.0.1:4173 is one of them.
// Nothing here reaches the internet; the page only talks to Bestie on 127.0.0.1:47823.
'use strict';

const { app, BrowserWindow, Menu, dialog, session, shell } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const HOST = '127.0.0.1';
const PORT = 4173;
const ROOT = path.join(__dirname, 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

let win = null;
let server = null;

/** Serve dist/ on loopback. Anything outside dist/ is refused; unknown paths fall back to index.html. */
function startServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, 'http://local');
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        let file = path.normalize(path.join(ROOT, rel));
        if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
          res.writeHead(403).end();
          return;
        }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
      } catch {
        res.writeHead(500).end();
      }
    });
    srv.on('error', reject);
    srv.listen(PORT, HOST, () => resolve(srv));
  });
}

/** Port already taken: fine if it is Momentum (a preview server), otherwise say so. */
function momentumAlreadyThere() {
  return new Promise((resolve) => {
    http
      .get({ host: HOST, port: PORT, path: '/', timeout: 1500 }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve(/<title>\s*Momentum/i.test(body)));
      })
      .on('error', () => resolve(false))
      .on('timeout', function () {
        this.destroy();
        resolve(false);
      });
  });
}

function boundsFile() {
  return path.join(app.getPath('userData'), 'window.json');
}

function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    if (b && Number.isFinite(b.width) && Number.isFinite(b.height)) return b;
  } catch {
    // first run
  }
  return { width: 1100, height: 720 };
}

function saveBounds() {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  try {
    fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() }));
  } catch {
    // not worth failing over
  }
}

function openWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 420,
    minHeight: 520,
    backgroundColor: '#0b0d10',
    title: 'Momentum',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // The trip clock, the Bestie checks and the road sound must keep running while you work in another window.
      backgroundThrottling: false,
      // Sound starts by itself, so a reload never leaves the trip silent.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  if (b.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadURL(`http://${HOST}:${PORT}/`);

  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('close', saveBounds);
  win.on('closed', () => (win = null));

  // The page asks before it is closed mid-trip; turn that into a clear question.
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Keep going', 'Close anyway'],
      defaultId: 0,
      cancelId: 0,
      title: 'Momentum',
      message: 'A trip is still running.',
      detail: 'If you close now, it counts as a pull-over.',
    });
    if (choice === 1) e.preventDefault();
  });

  // Keys: F11 full screen, Esc leaves it, Ctrl+R reloads, Ctrl+Shift+I opens the tools.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'Escape' && win.isFullScreen()) {
      win.setFullScreen(false);
    } else if (input.control && !input.shift && input.key.toLowerCase() === 'r') {
      win.webContents.reload();
      event.preventDefault();
    } else if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // Links leave the app for the real browser; the app itself never navigates away.
  const local = (u) => u.startsWith(`http://${HOST}:${PORT}/`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!local(url)) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.setAppUserModelId('com.elija.momentum');

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    // No camera, microphone, location or notifications for this page.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    try {
      server = await startServer();
    } catch (err) {
      if (!(err && err.code === 'EADDRINUSE' && (await momentumAlreadyThere()))) {
        dialog.showErrorBox('Momentum', `Port ${PORT} is already used by something else, so Momentum cannot start.\n\n${err && err.message}`);
        app.quit();
        return;
      }
    }
    openWindow();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    if (server) server.close();
  });
}
