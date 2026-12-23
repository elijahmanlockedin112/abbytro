import { defineConfig } from 'vite';

export default defineConfig({
  // allowedHosts lets the Tailscale name (elijahman.taileb0bc0.ts.net) through; without it Vite answers 403.
  server: { host: '127.0.0.1', port: 5173, strictPort: true, allowedHosts: ['.ts.net'] },
  build: { target: 'es2022', sourcemap: true },
});
