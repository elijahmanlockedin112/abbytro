import type { Theme, View } from '../types';
import { clamp, makeGlow, makeSurface, rng, type AnyCanvas } from '../util';

// World units are metres. The camera is a driver's eye on a three-lane night highway, centred in
// the middle lane. The still scenery (sky, hills, asphalt, headlight pool, edge lines, haze) is
// drawn once per resize into one image; each frame only moves what actually moves.
const H = 1.35; // eye height
const MPS = 16; // metres per second at normalised speed 1 (about 58 km/h: calm, not strobing)
const FAR = 220;

const ROAD_HALF = 6.4;
const SHOULDER = 8.2;
const EDGE_LINE = 5.6;
const LANE_LINES = [-1.8, 1.8];
const DASH_LEN = 3;
const DASH_PERIOD = 12;
const DASH_W = 0.14;
const EDGE_W = 0.16;
const SEAM_PERIOD = 17;

const RAIL_X = 8.8;
const RAIL_TOP = 0.85;
const RAIL_BOT = 0.5;
const POST_PERIOD = 4;
const REFLECTOR_PERIOD = 12;

const LAMP_PERIOD = 48;
const LAMP_X = 10.8;
const LAMP_H = 9;
const LAMP_ARM = 2.8;

const TREE_SPAN = 200;
const GANTRY_PERIOD = 420;

const HAZE = [30, 37, 50] as const;

interface Tree {
  x: number;
  z: number;
  h: number;
  w: number;
  pine: boolean;
}
interface Car {
  x: number;
  z: number;
  ratio: number;
  oncoming: boolean;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Night highway: asphalt in perspective, lane dashes, guard rails, pines, lamps, tail lights ahead and headlights coming. */
export function createRoadTheme(initialDensity: number): Theme {
  const rand = rng(7);
  const amber = makeGlow('255,186,104');
  const cool = makeGlow('214,226,244');
  const red = makeGlow('255,52,40');
  const white = makeGlow('255,246,226');

  let f = 1;
  let cx = 0;
  let cy = 0;
  let width = 0;
  let height = 0;
  let zBottom = 2;
  let distance = 0;
  let speedNow = 0;
  let density = initialDensity;
  let base: AnyCanvas | null = null;

  let trees: Tree[] = [];
  const cars: Car[] = [];
  let sx = new Float32Array(0);
  let sz = new Float32Array(0);

  const px = (x: number, z: number): number => cx + (x * f) / z;
  /** Screen y of a point `h` metres above the road at depth z. */
  const sy = (h: number, z: number): number => cy + ((H - h) * f) / z;

  // ---- the still picture ----------------------------------------------------------------------

  function ridge(ctx: CanvasRenderingContext2D, color: string, amp: number, k1: number, k2: number, k3: number, seed: number, fuzz: number): void {
    const r = rng(seed);
    const p1 = r() * 6.28;
    const p2 = r() * 6.28;
    const p3 = r() * 6.28;
    ctx.beginPath();
    ctx.moveTo(0, cy + 2);
    for (let x = 0; x <= width + 4; x += 3) {
      const n = 0.5 + 0.5 * (Math.sin(x * k1 + p1) * 0.5 + Math.sin(x * k2 + p2) * 0.3 + Math.sin(x * k3 + p3) * 0.2);
      ctx.lineTo(x, cy - amp * n - r() * fuzz);
    }
    ctx.lineTo(width + 4, cy + 2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function quad(ctx: CanvasRenderingContext2D, x0: number, x1: number, zf: number, zn: number): void {
    ctx.beginPath();
    ctx.moveTo(px(x0, zf), sy(0, zf));
    ctx.lineTo(px(x1, zf), sy(0, zf));
    ctx.lineTo(px(x1, zn), sy(0, zn));
    ctx.lineTo(px(x0, zn), sy(0, zn));
    ctx.closePath();
  }

  function buildBase(): void {
    const { canvas, ctx } = makeSurface(width, height);
    const c = ctx as CanvasRenderingContext2D;
    const zb = zBottom * 0.7;
    const zf = FAR * 3;

    // Sky, stars and the glow of a town beyond the hills.
    let g = c.createLinearGradient(0, 0, 0, cy);
    g.addColorStop(0, '#03050a');
    g.addColorStop(0.55, '#09101a');
    g.addColorStop(1, '#1b2331');
    c.fillStyle = g;
    c.fillRect(0, 0, width, cy + 2);
    const sr = rng(11);
    c.fillStyle = '#dce4f5';
    for (let i = 0; i < 80; i++) {
      c.globalAlpha = 0.2 + sr() * 0.5;
      const s = sr() < 0.12 ? 1.5 : 0.9;
      c.fillRect(sr() * width, sr() * cy * 0.72, s, s);
    }
    c.globalAlpha = 1;
    c.save();
    c.translate(cx * 1.06, cy);
    c.scale(1, 0.3);
    const hg = c.createRadialGradient(0, 0, 0, 0, 0, width * 0.6);
    hg.addColorStop(0, 'rgba(255,170,98,0.34)');
    hg.addColorStop(0.35, 'rgba(210,128,88,0.12)');
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = hg;
    c.fillRect(-width, -height / 0.3, width * 2, (height / 0.3) * 2);
    c.restore();

    // Hills and a ragged treeline.
    ridge(c, '#0f1621', height * 0.075, 0.0042, 0.0113, 0.027, 21, 0);
    ridge(c, '#091019', height * 0.04, 0.0091, 0.021, 0.05, 33, height * 0.012);

    // Ground, shoulders and asphalt.
    g = c.createLinearGradient(0, cy, 0, height);
    g.addColorStop(0, '#0c1118');
    g.addColorStop(1, '#05070b');
    c.fillStyle = g;
    c.fillRect(0, cy, width, height - cy);

    g = c.createLinearGradient(0, cy, 0, height);
    g.addColorStop(0, '#1d2430');
    g.addColorStop(0.5, '#10151b');
    g.addColorStop(1, '#0b0e13');
    c.fillStyle = g;
    quad(c, -SHOULDER, SHOULDER, zf, zb);
    c.fill();

    g = c.createLinearGradient(0, cy, 0, height);
    g.addColorStop(0, '#1f2631');
    g.addColorStop(0.07, '#12171e');
    g.addColorStop(0.4, '#0c1015');
    g.addColorStop(1, '#0a0c11');
    c.fillStyle = g;
    quad(c, -ROAD_HALF, ROAD_HALF, zf, zb);
    c.fill();

    // Polished wheel tracks.
    g = c.createLinearGradient(0, cy, 0, height);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,0.022)');
    c.fillStyle = g;
    for (const s of [-1, 1]) {
      quad(c, s * 0.7, s * 1.1, zf, zb);
      c.fill();
    }

    // Solid white edge lines.
    g = c.createLinearGradient(0, cy, 0, height * 0.85);
    g.addColorStop(0, 'rgba(228,232,238,0.05)');
    g.addColorStop(1, 'rgba(228,232,238,0.8)');
    c.fillStyle = g;
    for (const s of [-1, 1]) {
      quad(c, s * EDGE_LINE - EDGE_W / 2, s * EDGE_LINE + EDGE_W / 2, zf, zb);
      c.fill();
    }

    // Headlight pool in front of the car.
    c.save();
    c.beginPath();
    c.rect(0, cy, width, height - cy);
    c.clip();
    c.translate(cx, cy + (height - cy) * 0.62);
    c.scale(1, 0.5);
    const hl = c.createRadialGradient(0, 0, 0, 0, 0, width * 0.42);
    hl.addColorStop(0, 'rgba(255,243,212,0.2)');
    hl.addColorStop(0.45, 'rgba(255,236,190,0.07)');
    hl.addColorStop(1, 'rgba(255,236,190,0)');
    c.fillStyle = hl;
    c.fillRect(-width, -height, width * 2, height * 2);
    c.restore();

    // Haze where the road meets the sky.
    g = c.createLinearGradient(0, cy - height * 0.05, 0, cy + height * 0.1);
    g.addColorStop(0, `rgba(${HAZE[0]},${HAZE[1]},${HAZE[2]},0)`);
    g.addColorStop(0.45, `rgba(${HAZE[0]},${HAZE[1]},${HAZE[2]},0.6)`);
    g.addColorStop(1, `rgba(${HAZE[0]},${HAZE[1]},${HAZE[2]},0)`);
    c.fillStyle = g;
    c.fillRect(0, cy - height * 0.05, width, height * 0.15);

    base = canvas;
  }

  // ---- things that move -------------------------------------------------------------------------

  function plantTree(t: Tree, z: number): void {
    t.z = z;
    t.x = (rand() < 0.5 ? -1 : 1) * (14 + rand() * rand() * 42);
    t.pine = rand() < 0.75;
    t.h = t.pine ? 5 + rand() * 6 : 4 + rand() * 3;
    t.w = t.pine ? 2.2 + rand() * 1.4 : 3 + rand() * 2.4;
  }

  function seedScene(): void {
    const n = Math.round(46 + density * 90);
    trees = [];
    for (let i = 0; i < n; i++) {
      const t: Tree = { x: 0, z: 0, h: 0, w: 0, pine: true };
      plantTree(t, 3 + rand() * (TREE_SPAN - 3));
      trees.push(t);
    }
    cars.length = 0;
    const lanes = [0, 3.6, -3.6, 0];
    for (let i = 0; i < 4; i++) cars.push({ x: lanes[i], z: 55 + i * 42 + rand() * 20, ratio: 0.72 + rand() * 0.2, oncoming: false });
    const opposite = [-11.4, -15, -11.4, -15, -11.4];
    for (let i = 0; i < 5; i++) cars.push({ x: opposite[i], z: 90 + i * 120 + rand() * 80, ratio: 0.9 + rand() * 0.3, oncoming: true });

    const m = Math.round(70 + density * 150);
    sx = new Float32Array(m);
    sz = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      sx[i] = (rand() * 2 - 1) * ROAD_HALF;
      sz[i] = zBottom * 0.7 + rand() * 60;
    }
  }

  function drawSeams(ctx: CanvasRenderingContext2D): void {
    const off = distance % SEAM_PERIOD;
    for (let z = SEAM_PERIOD - off; z < 110; z += SEAM_PERIOD) {
      if (z < zBottom * 0.7) continue;
      const y = sy(0, z);
      ctx.strokeStyle = `rgba(0,0,0,${(0.3 * (1 - z / 110)).toFixed(3)})`;
      ctx.lineWidth = clamp((0.12 * f * H) / (z * z) + 0.5, 0.5, 5);
      ctx.beginPath();
      ctx.moveTo(px(-ROAD_HALF, z), y);
      ctx.lineTo(px(ROAD_HALF, z), y);
      ctx.stroke();
    }
  }

  function drawDashes(ctx: CanvasRenderingContext2D): void {
    const off = distance % DASH_PERIOD;
    const bands: [number, number, number][] = [
      [0, 40, 0.74],
      [40, 95, 0.5],
      [95, FAR, 0.3],
    ];
    for (const [lo, hi, alpha] of bands) {
      ctx.beginPath();
      for (const lx of LANE_LINES) {
        for (let z0 = -off; z0 < hi; z0 += DASH_PERIOD) {
          const zn = Math.max(z0, zBottom * 0.7, lo);
          const zf = Math.min(z0 + DASH_LEN, hi);
          if (zf <= zn) continue;
          const a = lx - DASH_W / 2;
          const b = lx + DASH_W / 2;
          ctx.moveTo(px(a, zn), sy(0, zn));
          ctx.lineTo(px(b, zn), sy(0, zn));
          ctx.lineTo(px(b, zf), sy(0, zf));
          ctx.lineTo(px(a, zf), sy(0, zf));
          ctx.closePath();
        }
      }
      ctx.fillStyle = `rgba(226,230,236,${alpha})`;
      ctx.fill();
    }
  }

  function drawSpeckles(ctx: CanvasRenderingContext2D): void {
    const tail = 0.12 + speedNow * 0.45;
    ctx.beginPath();
    for (let i = 0; i < sx.length; i++) {
      const z = sz[i];
      const x0 = px(sx[i], z);
      const y0 = sy(0, z);
      if (y0 > height + 4) continue;
      const zt = z + tail;
      ctx.moveTo(px(sx[i], zt), sy(0, zt));
      ctx.lineTo(x0, y0);
    }
    ctx.strokeStyle = 'rgba(190,198,214,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawTree(ctx: CanvasRenderingContext2D, t: Tree): void {
    const z = t.z;
    const s = f / z;
    const bx = px(t.x, z);
    const by = sy(0, z);
    const w = t.w * s;
    if (bx + w < -20 || bx - w > width + 20 || by < cy - 4) return;
    const hpx = t.h * s;
    // Trees close beside the car slide out of the headlight and fade rather than loom.
    ctx.globalAlpha = clamp((z - 6) / 22, 0, 1);
    if (ctx.globalAlpha <= 0.01) {
      ctx.globalAlpha = 1;
      return;
    }
    const lit = clamp(1 - z / 50, 0, 1);
    const far = Math.pow(clamp(z / FAR, 0, 1), 0.6);
    const r = Math.round(mix(mix(7, 30, lit), HAZE[0], far));
    const gC = Math.round(mix(mix(13, 44, lit), HAZE[1], far));
    const b = Math.round(mix(mix(14, 40, lit), HAZE[2], far));
    ctx.fillStyle = `rgb(${r},${gC},${b})`;
    ctx.beginPath();
    if (t.pine) {
      const hw = w / 2;
      ctx.moveTo(bx, by - hpx);
      ctx.lineTo(bx + hw * 0.42, by - hpx * 0.7);
      ctx.lineTo(bx + hw * 0.22, by - hpx * 0.7);
      ctx.lineTo(bx + hw * 0.72, by - hpx * 0.4);
      ctx.lineTo(bx + hw * 0.4, by - hpx * 0.4);
      ctx.lineTo(bx + hw, by - hpx * 0.1);
      ctx.lineTo(bx + hw * 0.1, by - hpx * 0.1);
      ctx.lineTo(bx + hw * 0.1, by);
      ctx.lineTo(bx - hw * 0.1, by);
      ctx.lineTo(bx - hw * 0.1, by - hpx * 0.1);
      ctx.lineTo(bx - hw, by - hpx * 0.1);
      ctx.lineTo(bx - hw * 0.4, by - hpx * 0.4);
      ctx.lineTo(bx - hw * 0.72, by - hpx * 0.4);
      ctx.lineTo(bx - hw * 0.22, by - hpx * 0.7);
      ctx.lineTo(bx - hw * 0.42, by - hpx * 0.7);
      ctx.closePath();
    } else {
      ctx.rect(bx - w * 0.04, by - hpx * 0.35, w * 0.08, hpx * 0.35);
      ctx.moveTo(bx + w * 0.5, by - hpx * 0.62);
      ctx.ellipse(bx, by - hpx * 0.64, w * 0.5, hpx * 0.36, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawRails(ctx: CanvasRenderingContext2D): void {
    const zn = Math.max(zBottom * 0.7, 2.4);
    const zf = 150;
    const g = ctx.createLinearGradient(0, cy, 0, height);
    g.addColorStop(0, 'rgba(150,160,176,0)');
    g.addColorStop(0.25, 'rgba(150,160,176,0.2)');
    g.addColorStop(1, 'rgba(176,186,200,0.55)');
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(px(s * RAIL_X, zf), sy(RAIL_TOP, zf));
      ctx.lineTo(px(s * RAIL_X, zn), sy(RAIL_TOP, zn));
      ctx.lineTo(px(s * RAIL_X, zn), sy(RAIL_BOT, zn));
      ctx.lineTo(px(s * RAIL_X, zf), sy(RAIL_BOT, zf));
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
    }
    // Posts.
    const off = distance % POST_PERIOD;
    ctx.beginPath();
    for (let z = POST_PERIOD - off; z < 75; z += POST_PERIOD) {
      if (z < zn) continue;
      for (const s of [-1, 1]) {
        const x = px(s * RAIL_X, z);
        ctx.moveTo(x, sy(0, z));
        ctx.lineTo(x, sy(RAIL_TOP + 0.04, z));
      }
    }
    ctx.strokeStyle = 'rgba(8,10,14,0.85)';
    ctx.lineWidth = clamp((0.1 * f) / 14, 1, 4);
    ctx.stroke();
    // Reflectors catching the headlights.
    const roff = distance % REFLECTOR_PERIOD;
    for (let z = REFLECTOR_PERIOD - roff; z < 130; z += REFLECTOR_PERIOD) {
      if (z < zn) continue;
      const a = clamp(1.25 - z / 90, 0.12, 1);
      const r = clamp((0.2 * f) / z, 0.9, 12);
      ctx.globalAlpha = a;
      for (const s of [-1, 1]) {
        const x = px(s * (RAIL_X - 0.15), z);
        const y = sy(RAIL_TOP - 0.1, z);
        ctx.drawImage(s > 0 ? cool : amber, x - r, y - r, r * 2, r * 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawLamps(ctx: CanvasRenderingContext2D): void {
    const off = distance % LAMP_PERIOD;
    const first = Math.floor(distance / LAMP_PERIOD);
    for (let j = 0, z = LAMP_PERIOD - off + LAMP_PERIOD * 3; j < 4; j++, z -= LAMP_PERIOD) {
      if (z < 2.5 || z > 190) continue;
      const idx = first + (3 - j);
      const s = idx % 2 === 0 ? 1 : -1;
      const poleX = px(s * LAMP_X, z);
      const headX = px(s * (LAMP_X - LAMP_ARM), z);
      if (headX < -300 || headX > width + 300) continue;
      const groundY = sy(0, z);
      const topY = sy(LAMP_H, z);
      const fade = clamp((190 - z) / 90, 0, 1);
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.moveTo(poleX, groundY);
      ctx.lineTo(poleX, topY);
      ctx.lineTo(headX, topY);
      ctx.strokeStyle = 'rgba(50,56,68,0.9)';
      ctx.lineWidth = clamp((0.2 * f) / z, 1, 7);
      ctx.stroke();
      const pw = (17 * f) / z;
      ctx.globalAlpha = fade * 0.32;
      ctx.drawImage(amber, headX - pw / 2, sy(0, z) - pw * 0.07, pw, pw * 0.14);
      ctx.globalAlpha = fade;
      const r = clamp((2.6 * f) / z, 5, 280);
      ctx.drawImage(amber, headX - r, topY - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawCar(ctx: CanvasRenderingContext2D, c: Car): void {
    const z = c.z;
    if (z < 5 || z > FAR) return;
    const s = f / z;
    const alpha = clamp((FAR - z) / 70, 0, 1);
    const x = px(c.x, z);
    if (x < -300 || x > width + 300) return;
    ctx.globalAlpha = alpha;
    if (!c.oncoming) {
      const bw = 1.85 * s;
      const bh = 1.3 * s;
      const gy = sy(0, z);
      const lit = clamp(1 - z / 70, 0, 1);
      ctx.fillStyle = `rgb(${Math.round(mix(14, 30, lit))},${Math.round(mix(17, 34, lit))},${Math.round(mix(22, 40, lit))})`;
      ctx.beginPath();
      ctx.rect(x - bw / 2, gy - bh * 0.74, bw, bh * 0.74);
      ctx.rect(x - bw * 0.36, gy - bh, bw * 0.72, bh * 0.3);
      ctx.fill();
      const ly = sy(0.8, z);
      const r = clamp(0.46 * s, 1.4, 90);
      for (const d of [-0.72, 0.72]) {
        const lx = px(c.x + d, z);
        ctx.drawImage(red, lx - r, ly - r, r * 2, r * 2);
      }
      ctx.globalAlpha = alpha * 0.28;
      const gw = 5 * s;
      ctx.drawImage(red, x - gw / 2, gy - gw * 0.04, gw, gw * 0.08);
    } else {
      const ly = sy(0.72, z);
      const r = clamp(0.8 * s, 2, 200);
      for (const d of [-0.68, 0.68]) {
        const lx = px(c.x + d, z);
        ctx.drawImage(white, lx - r, ly - r, r * 2, r * 2);
      }
      ctx.globalAlpha = alpha * 0.22;
      ctx.drawImage(white, x - r * 3, ly - r * 3, r * 6, r * 6);
      ctx.globalAlpha = alpha * 0.3;
      const gw = 9 * s;
      ctx.drawImage(white, x - gw / 2, sy(0, z) - gw * 0.04, gw, gw * 0.08);
    }
    ctx.globalAlpha = 1;
  }

  function drawGantry(ctx: CanvasRenderingContext2D): void {
    const z = GANTRY_PERIOD - (distance % GANTRY_PERIOD);
    if (z < 4 || z > 170) return;
    ctx.globalAlpha = clamp((170 - z) / 60, 0, 1);
    const l = px(-9.4, z);
    const r = px(9.4, z);
    const top = sy(7.2, z);
    const bot = sy(5.6, z);
    const ground = sy(0, z);
    const leg = clamp((0.4 * f) / z, 1, 12);
    ctx.fillStyle = 'rgba(12,16,22,0.96)';
    ctx.fillRect(l - leg, top, leg, ground - top);
    ctx.fillRect(r, top, leg, ground - top);
    ctx.fillRect(l - leg, top, r - l + leg * 2, Math.max(1, (bot - top) * 0.16));
    // Two green signs, lit from above.
    for (const [a, b] of [
      [-6.4, -0.6],
      [1.4, 7.2],
    ] as const) {
      const x0 = px(a, z);
      const x1 = px(b, z);
      ctx.fillStyle = 'rgba(8,52,38,0.96)';
      ctx.fillRect(x0, top + (bot - top) * 0.16, x1 - x0, (bot - top) * 0.84);
      ctx.strokeStyle = 'rgba(226,232,238,0.7)';
      ctx.lineWidth = clamp(0.05 * (f / z), 0.5, 2);
      ctx.strokeRect(x0 + 1, top + (bot - top) * 0.2, x1 - x0 - 2, (bot - top) * 0.76);
      ctx.fillStyle = 'rgba(226,232,238,0.55)';
      const lines = 2;
      for (let k = 0; k < lines; k++) ctx.fillRect(x0 + (x1 - x0) * 0.14, top + (bot - top) * (0.34 + k * 0.26), (x1 - x0) * (0.72 - k * 0.22), Math.max(1, (bot - top) * 0.08));
    }
    const gr = clamp((1.4 * f) / z, 4, 140);
    ctx.globalAlpha *= 0.5;
    for (const gx of [-3.5, 4.3]) ctx.drawImage(cool, px(gx, z) - gr, top - gr * 0.3, gr * 2, gr * 1.2);
    ctx.globalAlpha = 1;
  }

  return {
    id: 'road',
    resize(view) {
      width = view.width;
      height = view.height;
      f = height * 0.9;
      cx = view.cx;
      cy = height * 0.44;
      zBottom = (H * f) / Math.max(40, height - cy);
      buildBase();
      seedScene();
    },
    setDensity(d) {
      density = d;
      if (width) seedScene();
    },
    update(dt, speed) {
      speedNow = speed;
      const ds = speed * MPS * dt;
      distance += ds;
      for (const t of trees) {
        t.z -= ds;
        if (t.z < 3) plantTree(t, t.z + TREE_SPAN - 3);
      }
      for (const c of cars) {
        c.z -= ds * (c.oncoming ? 1 + c.ratio : 1 - c.ratio);
        if (c.oncoming) {
          if (c.z < 3) {
            c.z = 260 + rand() * 520;
            c.x = rand() < 0.5 ? -11.4 : -15;
            c.ratio = 0.9 + rand() * 0.3;
          }
        } else if (c.z < 8) {
          c.z = 150 + rand() * 70;
          c.x = [0, 3.6, -3.6][Math.floor(rand() * 3)];
          c.ratio = 0.72 + rand() * 0.2;
        }
      }
      const lo = zBottom * 0.7;
      for (let i = 0; i < sz.length; i++) {
        let z = sz[i] - ds;
        if (z < lo) {
          z += 60 - lo;
          sx[i] = (rand() * 2 - 1) * ROAD_HALF;
        }
        sz[i] = z;
      }
    },
    draw(ctx: CanvasRenderingContext2D, _view: View) {
      if (base) ctx.drawImage(base, 0, 0, width, height);
      drawSeams(ctx);
      drawDashes(ctx);
      drawSpeckles(ctx);
      trees.sort((a, b) => b.z - a.z);
      for (const t of trees) drawTree(ctx, t);
      for (const c of cars) if (c.oncoming) drawCar(ctx, c);
      drawRails(ctx);
      for (const c of cars.slice().sort((a, b) => b.z - a.z)) if (!c.oncoming) drawCar(ctx, c);
      drawLamps(ctx);
      drawGantry(ctx);
    },
  };
}
