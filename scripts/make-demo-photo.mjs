// Draws public/demo-aerial.jpg from the invented scene in src/lib/demo.ts.
// Nothing in the picture comes from a real photo: it is noise, blobs and lines from a fixed seed.
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const demo = await vite.ssrLoadModule("/src/lib/demo.ts");
const { runTraverse } = await vite.ssrLoadModule("/src/lib/survey.ts");
const corners = runTraverse(demo.DEMO_CALLS).corners;
const px = (p) => demo.demoPixel(p);

// The inverse camera, by fixed-point steps, so every pixel can be painted from its ground position.
const cam = demo.DEMO_CAMERA;
const scene = {
  cam,
  corners: corners.map(px),
  ground: corners,
  stream: demo.DEMO_STREAM,
  road: demo.DEMO_ROAD,
  barn: demo.DEMO_BARN,
  oak: demo.DEMO_OAK,
};
await vite.close();

const browser = await chromium.launch();
const page = await browser.newPage();
const url = await page.evaluate((s) => {
  const { width: W, height: H, metresPerPixel: M, turn, centre, bow } = s.cam;
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = canvas.getContext("2d");
  const A = (turn * Math.PI) / 180, C = Math.cos(A), S = Math.sin(A);
  const toGround = (x, y) => {
    let u = x - W / 2, v = y - H / 2;
    const u0 = u, v0 = v;
    for (let i = 0; i < 3; i++) { const k = 1 + (bow * (u * u + v * v)) / (W / 2) ** 2; u = u0 / k; v = v0 / k; }
    return [centre.x + (u * C - v * S) * M, centre.y + (-u * S - v * C) * M];
  };
  const toPixel = (x, y) => {
    const dx = (x - centre.x) / M, dy = (y - centre.y) / M;
    const u = dx * C - dy * S, v = -(dx * S + dy * C), k = 1 + (bow * (u * u + v * v)) / (W / 2) ** 2;
    return [W / 2 + u * k, H / 2 + v * k];
  };
  // Repeatable randomness.
  let seed = 20261;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const hash = (i, j) => { let n = (i * 374761393 + j * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  };
  const cloud = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1 + 7, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 3) * 0.15 + noise(x * 9, y * 9) * 0.08;
  const segDist = (x, y, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
  };
  const pathDist = (x, y, p) => { let d = 1e9; for (let i = 0; i + 1 < p.length; i++) d = Math.min(d, segDist(x, y, p[i], p[i + 1])); return d; };
  const inside = (x, y, p) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i].y > y !== p[j].y > y && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) r = !r; return r; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));

  const wood = (x, y) => {
    // How wooded a spot is: the edges of the view, both banks of the stream, and the far north.
    const st = pathDist(x, y, s.stream);
    const edge = inside(x, y, s.ground) ? Math.min(...s.ground.map((p, i) => segDist(x, y, p, s.ground[(i + 1) % s.ground.length]))) : -8;
    let w = 0.35 - edge * 0.045 + (cloud(x / 26, y / 26) - 0.5) * 1.5;
    if (st > 3 && st < 15) w += 0.35;
    if (x < -18 && y < 70) w -= 0.75; // the neighbour's hayfield
    if (y > 138) w += 0.4;
    if (segDist(x, y, s.road[0], s.road[1]) < 10) w = -1;
    if (y < -18) w -= 0.25;
    return w;
  };

  const img = g.createImageData(W, H);
  const roadDir = Math.atan2(s.road[1].y - s.road[0].y, s.road[1].x - s.road[0].x);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const [x, y] = toGround(i, j);
    const big = cloud(x / 34, y / 34), mid = cloud(x / 6, y / 6), fine = hash(i, j), tuft = noise(x * 1.7, y * 1.7);
    let c = mix([112, 122, 70], [158, 151, 98], (big - 0.3) * 2);
    c = mix(c, [84, 104, 56], (mid - 0.5) * 2.2);
    if (x < -18 && y < 72 && y > -4) { // mown rows
      const row = Math.sin((x * Math.cos(0.12) + y * Math.sin(0.12)) * 2.1);
      c = mix(mix([152, 156, 92], [128, 140, 78], row * 0.5 + 0.5), c, 0.3);
    }
    const w = wood(x, y);
    if (w > 0.25) c = mix(c, [58, 70, 40], (w - 0.25) * 2.2);
    const sd = pathDist(x, y, s.stream) + (mid - 0.5) * 1.1;
    if (sd < 5) c = mix([72, 88, 50], c, (sd - 1.5) / 3.5);
    if (sd < 1.6) c = mix([44, 58, 60], [96, 92, 74], (sd - 0.9) / 0.7);
    if (sd < 0.7 && tuft > 0.72) c = mix(c, [150, 168, 172], 0.45);
    const rd = segDist(x, y, s.road[0], s.road[1]);
    const across = -(x - s.road[0].x) * Math.sin(roadDir) + (y - s.road[0].y) * Math.cos(roadDir);
    if (rd < 6.2) c = mix([132, 126, 92], c, (rd - 4) / 2.2 + (mid - 0.5));
    if (rd < 3.3) {
      c = mix([142, 138, 131], [160, 154, 143], mid);
      if (Math.abs(Math.abs(across) - 1.1) < 0.45) c = mix(c, [124, 120, 114], 0.6);
    }
    const n = (fine - 0.5) * 17 + (tuft - 0.5) * 15;
    const k = (j * W + i) * 4;
    img.data[k] = c[0] + n; img.data[k + 1] = c[1] + n; img.data[k + 2] = c[2] + n * 0.8; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);

  // Tyre tracks into the old barn.
  const sun = [-0.52, -0.62]; // shadows fall up and to the left in the picture
  g.lineCap = "round"; g.lineJoin = "round";
  for (const off of [-0.8, 0.8]) {
    g.beginPath();
    [[7 + off, -4], [8 + off, 30], [11 + off, 62], [19 + off, 95]].forEach(([x, y], i) => { const p = toPixel(x, y); i ? g.lineTo(...p) : g.moveTo(...p); });
    g.strokeStyle = "rgba(150,138,104,.42)"; g.lineWidth = 4.5; g.stroke();
  }
  // The barn, with its shadow.
  const box = ({ x, y, width, depth, rotation }) => { const a = (rotation * Math.PI) / 180; return [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, 0], [1, 0]].map(([u, v]) => toPixel(x + (u * width * Math.cos(a) - v * depth * Math.sin(a)) / 2, y + (u * width * Math.sin(a) + v * depth * Math.cos(a)) / 2)); };
  const fill = (ps, style) => { g.beginPath(); ps.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fillStyle = style; g.fill(); };
  const b = box(s.barn);
  fill([b[3], b[2], b[1], [b[1][0] + sun[0] * 26, b[1][1] + sun[1] * 26], [b[2][0] + sun[0] * 26, b[2][1] + sun[1] * 26], [b[3][0] + sun[0] * 26, b[3][1] + sun[1] * 26], [b[0][0] + sun[0] * 26, b[0][1] + sun[1] * 26], b[0]], "rgba(20,26,22,.5)");
  fill([b[0], b[1], b[5], b[4]], "#a9a39a"); fill([b[4], b[5], b[2], b[3]], "#837d76");
  g.strokeStyle = "rgba(70,62,56,.35)"; g.lineWidth = 1;
  for (let i = 1; i < 16; i++) { const t = i / 16; g.beginPath(); g.moveTo(b[0][0] + (b[1][0] - b[0][0]) * t, b[0][1] + (b[1][1] - b[0][1]) * t); g.lineTo(b[3][0] + (b[2][0] - b[3][0]) * t, b[3][1] + (b[2][1] - b[3][1]) * t); g.stroke(); }
  fill([[b[0][0] + 14, b[0][1] - 10], [b[0][0] + 34, b[0][1] - 5], [b[0][0] + 31, b[0][1] - 16], [b[0][0] + 16, b[0][1] - 20]], "rgba(128,82,58,.55)");

  // Trees, far ones first so near crowns overlap them the way they do from above.
  const trees = [];
  for (let n = 0; n < 9000; n++) {
    const i = rnd() * (W + 60) - 30, j = rnd() * (H + 60) - 30, [x, y] = toGround(i, j);
    const w = wood(x, y), keep = rnd();
    const r = (rnd() < 0.55 ? 1.1 + rnd() * 1.2 : 1.9 + rnd() * 2.1);
    if (w * 0.8 < keep && !(w > -0.2 && keep < 0.012)) continue;
    if (pathDist(x, y, s.stream) < r + 0.6 || segDist(x, y, s.road[0], s.road[1]) < r + 4.5) continue;
    if (Math.hypot(x - s.barn.x, y - s.barn.y) < 11 + r || Math.hypot(x - s.oak.x, y - s.oak.y) < s.oak.r + r) continue;
    if (s.ground.some((p) => Math.hypot(x - p.x, y - p.y) < r + 1.6)) continue; // corners stay in view
    if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < (t.r + r) * 0.62)) continue;
    trees.push({ x, y, r, fir: rnd() < 0.6, tone: rnd() });
  }
  trees.push({ ...s.oak, fir: false, tone: 0.35, big: true });
  trees.sort((a, c) => a.r - c.r);
  for (const t of trees) {
    const [i, j] = toPixel(t.x, t.y), r = t.r / M, h = r * (t.fir ? 1.5 : 1);
    g.fillStyle = "rgba(16,24,18,.42)"; g.beginPath(); g.ellipse(i + sun[0] * h, j + sun[1] * h, r * 0.95, r * 0.95, 0, 0, 7); g.fill();
  }
  for (const t of trees) {
    const [i, j] = toPixel(t.x, t.y), r = t.r / M;
    const base = t.fir ? [38 + t.tone * 16, 58 + t.tone * 18, 38 + t.tone * 10] : [78 + t.tone * 48, 98 + t.tone * 26, 42 + t.tone * 10];
    const blobs = t.fir ? 26 : t.big ? 170 : 38;
    g.fillStyle = `rgb(${base.map((v) => v * 0.72 | 0)})`; g.beginPath(); g.arc(i, j, r * 0.9, 0, 7); g.fill();
    for (let n = 0; n < blobs; n++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r * 0.92, u = Math.cos(a) * d, v = Math.sin(a) * d;
      const lit = 0.86 + ((-u * sun[0] - v * sun[1]) / r) * 0.36 + (rnd() - 0.5) * 0.22 + (t.fir ? (1 - d / r) * 0.22 : 0);
      g.fillStyle = `rgba(${base.map((q) => Math.min(255, q * lit * 1.12) | 0)},.85)`;
      g.beginPath(); g.arc(i + u, j + v, r * (t.fir ? 0.17 : t.big ? 0.1 : 0.21) * (0.7 + rnd() * 0.6), 0, 7); g.fill();
    }
  }
  // Survey targets: white crosses of plywood at each corner.
  for (const p of s.corners) {
    g.strokeStyle = "rgba(20,24,20,.35)"; g.lineWidth = 5; g.beginPath(); g.moveTo(p.x - 7, p.y - 6); g.lineTo(p.x + 5, p.y + 6); g.moveTo(p.x + 5, p.y - 6); g.lineTo(p.x - 7, p.y + 6); g.stroke();
    g.strokeStyle = "#f4f4ee"; g.lineWidth = 3.4; g.beginPath(); g.moveTo(p.x - 6, p.y - 6); g.lineTo(p.x + 6, p.y + 6); g.moveTo(p.x + 6, p.y - 6); g.lineTo(p.x - 6, p.y + 6); g.stroke();
  }
  // Slight softness, as a real lens has.
  const soft = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const f = soft.getContext("2d");
  f.filter = "blur(0.6px) contrast(1.05) saturate(1.05)"; f.drawImage(canvas, 0, 0);
  return soft.toDataURL("image/jpeg", 0.74);
}, scene);
await browser.close();
const bytes = Buffer.from(url.split(",")[1], "base64");
writeFileSync(new URL("../public/demo-aerial.jpg", import.meta.url), bytes);
console.log(`public/demo-aerial.jpg, ${Math.round(bytes.length / 1024)} KB`);
