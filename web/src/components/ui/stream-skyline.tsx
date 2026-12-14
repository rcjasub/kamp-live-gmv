"use client";

/**
 * A live stream's sales as a heatmap that stands up into a city.
 *
 * Adapted from the "ContributionSkyline" component (a year of days, 7 rows x 53 weeks) to any row x column grid:
 * here rows are products and columns are 10-minute blocks. Three views of the same numbers:
 *   Bars    - the plain chart (HoverTraceBarChart): total GMV per column; hover traces a bar, rests on the peak.
 *   Heatmap - the grid, deeper colour for more GMV.
 *   3D      - the grid stands up into a city, every tower as tall as its GMV. Drag to orbit (all the way round, and
 *             up/down to tilt), scroll / pinch / +- to zoom, Reset to come home.
 * Point at a bar or tower to read it; point at a chip and only the cells it's about stay lit.
 */

import {
  AnimatePresence,
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
} from "framer-motion";
import {
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import HoverTraceBarChart from "@/components/ui/hover-trace-bar-chart";

export type SkylineCell = { gmv: number; orders: number; units: number };

export type StreamSkylineProps = {
  title?: string;
  subtitle?: React.ReactNode;
  /** row labels (short, for the axis) and full names (for the tooltip), back row first */
  rows: { short: string; name: string }[];
  /** column labels, e.g. block start times */
  cols: string[];
  /** cells[row][col] */
  cells: SkylineCell[][];
  /** minutes per column, for the tooltip's end time */
  colMinutes?: number;
  /** the colours for none, then four levels, light to deep */
  palette?: [string, string, string, string, string];
  /** which view to open on: the plain bar chart, the flat heatmap, or the 3D city */
  defaultView?: "bars" | "grid" | "sky";
  sound?: boolean;
  /** 0 to 1 */
  volume?: number;
  autoplay?: boolean;
  className?: string;
};

// ───────────── sound: small synthesised notes, no audio files. The browser keeps it silent until the visitor has
// clicked or pressed a key somewhere on the page. ─────────────

type Engine = { ctx: AudioContext; noise: AudioBuffer };
const ENGINE_KEY = "__uiSoundEngine";
const engine = () =>
  (globalThis as unknown as Record<string, Engine | undefined>)[ENGINE_KEY] ?? null;
function unlockAudio() {
  const g = globalThis as unknown as Record<string, Engine | undefined>;
  const e = g[ENGINE_KEY];
  if (e) {
    if (e.ctx.state === "suspended") void e.ctx.resume();
    return;
  }
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  g[ENGINE_KEY] = { ctx, noise };
}

type NoteOpts = { at?: number; dur?: number; gain?: number; type?: OscillatorType; glide?: number; bell?: number };
type Sound = {
  note: (freq: number, o?: NoteOpts) => void;
  whoosh: (from: number, to: number, o?: { at?: number; dur?: number; gain?: number }) => void;
  tick: (o?: { at?: number; freq?: number; gain?: number }) => void;
};

function useSound(enabled: boolean, volume: number): Sound {
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("pointerdown", unlockAudio, true);
    window.addEventListener("keydown", unlockAudio, true);
    return () => {
      window.removeEventListener("pointerdown", unlockAudio, true);
      window.removeEventListener("keydown", unlockAudio, true);
    };
  }, [enabled]);
  const on = useRef(enabled);
  on.current = enabled;
  const vol = useRef(volume);
  vol.current = Math.max(0, Math.min(1, volume));
  return useMemo(() => {
    const live = () => {
      const e = engine();
      return e && on.current && vol.current > 0 && e.ctx.state === "running" ? e : null;
    };
    const env = (ctx: AudioContext, t: number, peak: number, attack: number, dur: number) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      return g;
    };
    return {
      note(freq, o = {}) {
        const e = live();
        if (!e) return;
        const { ctx } = e;
        const t = ctx.currentTime + 0.01 + (o.at ?? 0);
        const dur = o.dur ?? 0.3;
        const peak = (o.gain ?? 0.14) * vol.current;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 7000;
        lp.connect(ctx.destination);
        const g = env(ctx, t, peak, 0.006, dur);
        g.connect(lp);
        const a = ctx.createOscillator();
        a.type = o.type ?? "sine";
        a.frequency.setValueAtTime(freq, t);
        if (o.glide) a.frequency.exponentialRampToValueAtTime(o.glide, t + dur * 0.6);
        a.connect(g);
        a.start(t);
        a.stop(t + dur + 0.05);
        const bell = o.bell ?? 0.25;
        if (bell > 0) {
          const g2 = env(ctx, t, peak * bell, 0.003, dur * 0.4);
          g2.connect(lp);
          const b = ctx.createOscillator();
          b.frequency.setValueAtTime(freq * 2.76, t);
          if (o.glide) b.frequency.exponentialRampToValueAtTime(o.glide * 2.76, t + dur * 0.6);
          b.connect(g2);
          b.start(t);
          b.stop(t + dur * 0.4 + 0.05);
        }
      },
      whoosh(from, to, o = {}) {
        const e = live();
        if (!e) return;
        const { ctx, noise } = e;
        const t = ctx.currentTime + 0.01 + (o.at ?? 0);
        const dur = Math.min(0.95, o.dur ?? 0.4);
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.Q.value = 1.1;
        bp.frequency.setValueAtTime(from, t);
        bp.frequency.exponentialRampToValueAtTime(to, t + dur);
        const g = ctx.createGain();
        const peak = (o.gain ?? 0.08) * vol.current;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + dur * 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(bp).connect(g).connect(ctx.destination);
        src.start(t, Math.random() * 0.3);
        src.stop(t + dur + 0.05);
      },
      tick(o = {}) {
        const e = live();
        if (!e) return;
        const { ctx, noise } = e;
        const t = ctx.currentTime + 0.005 + (o.at ?? 0);
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = o.freq ?? 3200;
        bp.Q.value = 4;
        const g = env(ctx, t, (o.gain ?? 0.09) * vol.current, 0.001, 0.03);
        src.connect(bp).connect(g).connect(ctx.destination);
        src.start(t, Math.random() * 0.5);
        src.stop(t + 0.05);
      },
    } satisfies Sound;
  }, []);
}

/** one hue, light to deep (sequential), so darker always means more GMV */
const PALETTE: [string, string, string, string, string] = ["#ebedf0", "#b6d5f8", "#6aabf1", "#257de0", "#0f4a96"];
const money = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: 0 });

type Cell = { w: number; d: number; v: number; lvl: number; meta: SkylineCell };
type Pt = [number, number];
type Focus = "peak" | "top" | "spike" | null;

const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(k >= 1 ? c + (255 - c) * (k - 1) : c * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
const mix = (a: string, b: string, t: number) => {
  if (t <= 0.001) return a;
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0")}`;
};
const inPoly = (x: number, y: number, p: Pt[]) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
      c = !c;
  }
  return c;
};
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const addMinutes = (hhmm: string, m: number) => {
  const [h, mm] = hhmm.split(":").map(Number);
  const t = h * 60 + mm + m;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
/** "20:30" -> "8:30 PM" */
const to12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

type View = "bars" | "grid" | "sky";
const VIEWS: { id: View; label: string }[] = [
  { id: "bars", label: "Bars" },
  { id: "sky", label: "3D" },
];
const PITCH = 54; // default camera tilt in 3D, degrees from straight down
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export default function StreamSkyline({
  title = "Sales skyline",
  subtitle,
  rows,
  cols,
  cells: grid,
  colMinutes = 10,
  palette = PALETTE,
  defaultView = "bars",
  sound = true,
  volume = 0.8,
  autoplay = false,
  className = "",
}: StreamSkylineProps) {
  const reduce = !!useReducedMotion();
  const sfx = useSound(sound, volume);
  const uid = useId().replace(/:/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const tipEl = useRef<HTMLDivElement>(null);
  const tipPos = useRef({ x: 0, y: 0 });
  const inView = useInView(rootRef, { margin: "100px" });
  const seen = useInView(rootRef, { once: true, amount: 0.3 });
  const touched = useRef(false);
  const [view, setView] = useState<View>(defaultView);
  const sky = view === "sky";
  const [w, setW] = useState(900);
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<Focus>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const [moved, setMoved] = useState(false); // has the camera left its home position?

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.getBoundingClientRect().width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = w < 600;
  const R = rows.length;
  const C = cols.length;
  const padL = narrow ? 78 : 96;

  // ------------------------------------------------------------ the grid (column-major: i = col * R + row)
  const { cells, max, peakCol, topRow, spike, colSum, colOrders, colUnits } = useMemo(() => {
    const vals = grid.flatMap((r) => r.map((c) => c.gmv));
    const sorted = vals.filter((v) => v > 0).sort((a, b) => a - b);
    const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * f))] ?? 1;
    const cut = [q(0.25), q(0.5), q(0.75)];
    const cells: Cell[] = [];
    for (let c = 0; c < C; c++)
      for (let r = 0; r < R; r++) {
        const meta = grid[r][c];
        const v = meta.gmv;
        const lvl = v <= 0 ? 0 : v <= cut[0] ? 1 : v <= cut[1] ? 2 : v <= cut[2] ? 3 : 4;
        cells.push({ w: c, d: r, v, lvl, meta });
      }
    const colSum = cols.map((_, c) => grid.reduce((a, r) => a + r[c].gmv, 0));
    const colOrders = cols.map((_, c) => grid.reduce((a, r) => a + r[c].orders, 0));
    const colUnits = cols.map((_, c) => grid.reduce((a, r) => a + r[c].units, 0));
    const rowSum = grid.map((r) => r.reduce((a, x) => a + x.gmv, 0));
    // the biggest spike: the cell furthest above its own product's typical block
    let spike = { i: 0, lift: 0 };
    grid.forEach((r, ri) => {
      const m = median(r.map((x) => x.gmv)) || 1;
      r.forEach((x, ci) => {
        if (x.gmv / m > spike.lift) spike = { i: ci * R + ri, lift: x.gmv / m };
      });
    });
    return {
      cells,
      max: Math.max(1, ...vals),
      peakCol: { c: colSum.indexOf(Math.max(...colSum)), v: Math.max(...colSum) },
      topRow: { r: rowSum.indexOf(Math.max(...rowSum)), v: Math.max(...rowSum) },
      spike,
      colSum,
      colOrders,
      colUnits,
    };
  }, [grid, cols, R, C]);

  const inFocus = (i: number) =>
    focus === "peak"
      ? cells[i].w === peakCol.c
      : focus === "top"
        ? cells[i].d === topRow.r
        : focus === "spike"
          ? i === spike.i
          : true;

  // ------------------------------------------------------------ camera
  const P = useMotionValue(defaultView === "sky" ? 1 : 0); // 0 flat, 1 standing
  const yaw = useMotionValue(0); // turn, degrees, unbounded: walk all the way round
  const pitch = useMotionValue(0); // tilt offset from PITCH, degrees
  const zoom = useMotionValue(1);
  // where the camera is heading; the rendered yaw/pitch/zoom glide after these every frame, so motion is damped
  const tYaw = useMotionValue(0);
  const tPitch = useMotionValue(0);
  const tZoom = useMotionValue(1);
  const flatH = useMemo(() => {
    const pitchPx = (Math.min(w, 980) - (narrow ? 32 : 48) - padL) / C;
    return Math.round(Math.min(pitchPx, 44) * R + 46);
  }, [w, narrow, padL, C, R]);
  const skyH = narrow ? Math.round(Math.min(360, (w - 32) * 0.8 + 34)) : 460;
  const H = useMotionValue(defaultView === "sky" ? skyH : flatH);
  useEffect(() => {
    const update = () => H.set(flatH + (skyH - flatH) * ease(Math.min(1, P.get() * 1.4)));
    update();
    return P.on("change", update);
  }, [P, H, flatH, skyH]);

  const resetCamera = (dur = 0.9) => {
    // take the short way home, however many turns the visitor made
    const y = tYaw.get();
    const wrapped = ((((y + 180) % 360) + 360) % 360) - 180;
    yaw.set(yaw.get() + (wrapped - y));
    tYaw.set(wrapped);
    if (dur === 0 || reduce) {
      for (const [t, v] of [[tYaw, 0], [tPitch, 0], [tZoom, 1], [yaw, 0], [pitch, 0], [zoom, 1]] as const) {
        t.stop();
        t.set(v);
      }
    } else {
      const opts = { duration: dur, ease: [0.5, 0, 0.3, 1] as const };
      animate(tYaw, 0, opts);
      animate(tPitch, 0, opts);
      animate(tZoom, 1, opts);
    }
    setMoved(false);
  };

  const go = (to: View) => {
    if (to === view) return;
    const from = view;
    setView(to);
    setHover(null);
    setTip(null);
    if (to === "bars") {
      P.set(0);
      resetCamera(0);
      return;
    }
    if (from === "bars") P.set(0);
    if (to !== "sky") resetCamera(1.1);
    if (reduce) {
      P.set(to === "sky" ? 1 : 0);
      return;
    }
    animate(P, to === "sky" ? 1 : 0, {
      duration: to === "sky" ? 1.9 : 1.1,
      ease: to === "sky" ? [0.33, 0, 0.2, 1] : [0.5, 0, 0.3, 1],
    });
    if (to === "sky") {
      sfx.whoosh(300, 1400, { dur: 0.9, gain: 0.05 });
      [523, 659, 784, 1047].forEach((f, i) => sfx.note(f, { at: 0.25 + i * 0.16, dur: 0.5, gain: 0.045, bell: 0.4 }));
    } else sfx.whoosh(1400, 300, { dur: 0.6, gain: 0.04 });
  };

  // ------------------------------------------------------------ drawing
  const geom = useRef<{ tops: Pt[][]; sides: Pt[][][]; order: number[] }>({ tops: [], sides: [], order: [] });
  const state = useRef({ hover, focusOn: focus != null, inFocus, cells, max, palette, R, C, narrow, padL, rows, cols });
  state.current = { hover, focusOn: focus != null, inFocus, cells, max, palette, R, C, narrow, padL, rows, cols };
  const glow = useRef<number[]>([]);
  const lift = useRef<number[]>([]);
  const showCanvas = view !== "bars";

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv || !inView || !showCanvas) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let raf = 0;
    let last = performance.now();
    const t0 = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = state.current;
      const cw = cv.clientWidth;
      const ch = cv.clientHeight;
      if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
        cv.width = Math.round(cw * dpr);
        cv.height = Math.round(ch * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const k = 1 - Math.exp(-dt * 12);
      yaw.set(yaw.get() + (tYaw.get() - yaw.get()) * k);
      pitch.set(pitch.get() + (tPitch.get() - pitch.get()) * k);
      zoom.set(zoom.get() + (tZoom.get() - zoom.get()) * k);
      const p = P.get();
      const e = ease(p);
      const Wk = st.C;
      const Rn = st.R;
      const gx = Wk / 2;
      const gy = Rn / 2;
      const b = (clamp(PITCH + pitch.get(), 12, 84) * e * Math.PI) / 180;
      const cb = Math.cos(b);
      const sb = Math.sin(b);
      const makeProj = (deg: number) => {
        const a = (deg * Math.PI) / 180;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        return {
          ca,
          sa,
          proj: (x: number, y: number, z: number): Pt => {
            const X = x - gx;
            const Y = y - gy;
            return [X * ca - Y * sa, (X * sa + Y * ca) * cb - z * sb];
          },
        };
      };
      // fit the box using the home angle, so turning the city doesn't make it breathe in and out
      const home = makeProj(-16 * e); // flat heatmap is framed by its own corners
      const { ca, sa, proj } = makeProj(-16 * e + yaw.get() * e);
      const depth = (x: number, y: number) => (x - gx) * sa + (y - gy) * ca;
      // tallest tower, in cell widths: a single row of bars can stand much taller than a city of 8 rows
      const towerH = Rn === 1 ? 9 : 5.15;
      const zMax = (towerH + 0.05) * e;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [cx, cy] of [[0, 0], [Wk, 0], [0, Rn], [Wk, Rn]])
        for (const z of [0, zMax]) {
          const [x, y] = home.proj(cx, cy, z);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x);
          y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      // once standing, frame the city by the circle round its footprint, so it keeps its size and place however it's
      // turned; and by the default tilt (or flatter), so tilting doesn't zoom in and out either
      const bFit = Math.min(b, (PITCH * e * Math.PI) / 180);
      const rad = Math.hypot(Wk, Rn) / 2;
      x0 += (-rad - x0) * e;
      x1 += (rad - x1) * e;
      y0 += (-rad * Math.cos(bFit) - zMax * Math.sin(bFit) - y0) * e;
      y1 += (rad * Math.cos(bFit) - y1) * e;
      const padL = st.padL * (1 - (st.narrow ? 0.15 : 0.6) * e);
      const padB = 24;
      const S =
        Math.min((cw - padL - 4) / (x1 - x0), (ch - padB - 6) / (y1 - y0), e < 0.5 ? 44 : Infinity) *
        (1 + (zoom.get() - 1) * e);
      const ox = padL + (cw - padL - 4) / 2 - ((x0 + x1) / 2) * S;
      const oy = 4 + (ch - padB - 6) / 2 - ((y0 + y1) / 2) * S;
      const scr = (x: number, y: number, z: number): Pt => {
        const [u, v] = proj(x, y, z);
        return [ox + u * S, oy + v * S];
      };

      if (e > 0.02) {
        const g = [scr(-0.4, -0.4, 0), scr(Wk + 0.4, -0.4, 0), scr(Wk + 0.4, Rn + 0.4, 0), scr(-0.4, Rn + 0.4, 0)];
        ctx.save();
        ctx.globalAlpha = 0.55 * e;
        ctx.fillStyle = "#f2f3f5";
        ctx.shadowColor = "rgba(0,0,0,.18)";
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 10;
        ctx.beginPath();
        g.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // labels first, on the ground, so towers stand in front of them when you walk round: time labels along the front edge, product labels down the left: laid on the ground so they travel with it
      ctx.fillStyle = "#86868b";
      ctx.font = `${st.narrow ? 10 : 11}px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      const every = st.narrow ? 6 : 3;
      ctx.textAlign = "center";
      st.cols.forEach((label, c) => {
        if (c % every) return;
        const [x, y] = scr(c + 0.5, Rn + 0.6 + 0.25 * e, 0);
        ctx.globalAlpha = 1 - 0.25 * e;
        ctx.fillText(to12(label), x, y);
      });
      // product names sit just off the near end of each row; once turned round, they follow whichever end faces us
      const rowGap = Math.abs(scr(-0.3, 1.5, 0)[1] - scr(-0.3, 0.5, 0)[1]);
      const rowStep = Math.max(1, Math.ceil(13 / Math.max(1, rowGap)));
      const leftEnd = scr(0, gy, 0)[0] <= scr(Wk, gy, 0)[0];
      ctx.textAlign = leftEnd ? "right" : "left";
      // a single row needs no row label
      if (Rn > 1) st.rows.forEach((row, d) => {
        if (d % rowStep) return;
        const [x, y] = scr(leftEnd ? -0.3 : Wk + 0.3, d + 0.5, 0);
        ctx.globalAlpha = 1 - 0.35 * e;
        ctx.fillText(row.short, x + (leftEnd ? -2 : 2), y);
      });
      ctx.globalAlpha = 1;

      const cells = st.cells;
      const n = cells.length;
      if (glow.current.length !== n) glow.current = cells.map(() => 1);
      if (lift.current.length !== n) lift.current = cells.map(() => 0);
      const order = cells
        .map((_, i) => i)
        .sort((i, j) => depth(cells[i].w + 0.5, cells[i].d + 0.5) - depth(cells[j].w + 0.5, cells[j].d + 0.5));
      const tops: Pt[][] = new Array(n);
      const sides: Pt[][][] = new Array(n);
      const gap = 0.14 + 0.06 * e;
      const appear = reduce ? 1 : Math.min(1, (now - t0) / 700);
      const faces: [number, number, number][] = [[1, 0, 0.74], [-1, 0, 0.9], [0, 1, 0.62], [0, -1, 0.95]];
      for (const i of order) {
        const c = cells[i];
        const want = st.focusOn ? (st.inFocus(i) ? 1 : 0.12) : st.hover != null ? (i === st.hover ? 1 : 0.82) : 1;
        glow.current[i] += (want - glow.current[i]) * Math.min(1, dt * 10);
        lift.current[i] += ((i === st.hover ? 1 : 0) - lift.current[i]) * Math.min(1, dt * 12);
        const wave = ease(p * 1.45 - (c.w / Wk) * 0.45);
        // height is exactly proportional to the cell's value (a $600 tower is twice a $300 one); only a cell with
        // no sales at all gets a thin flat tile so the grid has no holes
        const hgt = (c.v > 0 ? (c.v / st.max) * towerH : 0.06) * wave + lift.current[i] * 0.35 * e;
        const xa = c.w + gap / 2, xb = c.w + 1 - gap / 2, ya = c.d + gap / 2, yb = c.d + 1 - gap / 2;
        const top: Pt[] = [scr(xa, ya, hgt), scr(xb, ya, hgt), scr(xb, yb, hgt), scr(xa, yb, hgt)];
        tops[i] = top;
        const gl = glow.current[i] * appear;
        const base = mix(st.palette[c.lvl], "#eceef1", 1 - gl);
        sides[i] = [];
        ctx.globalAlpha = appear;
        if (hgt > 0.02 && e > 0.01) {
          for (const [nx, ny, k] of faces) {
            if (nx * sa + ny * ca <= 0.001) continue;
            const q: Pt[] =
              nx === 1
                ? [scr(xb, ya, hgt), scr(xb, yb, hgt), scr(xb, yb, 0), scr(xb, ya, 0)]
                : nx === -1
                  ? [scr(xa, yb, hgt), scr(xa, ya, hgt), scr(xa, ya, 0), scr(xa, yb, 0)]
                  : ny === 1
                    ? [scr(xb, yb, hgt), scr(xa, yb, hgt), scr(xa, yb, 0), scr(xb, yb, 0)]
                    : [scr(xa, ya, hgt), scr(xb, ya, hgt), scr(xb, ya, 0), scr(xa, ya, 0)];
            sides[i].push(q);
            const g = ctx.createLinearGradient(q[0][0], q[0][1], q[3][0], q[3][1]);
            g.addColorStop(0, shade(base, k));
            g.addColorStop(1, shade(base, k * 0.8));
            ctx.fillStyle = g;
            ctx.beginPath();
            q.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.closePath();
            ctx.fill();
          }
        }
        const r = (2.6 * (1 - e) + 0.6) * Math.min(1, S / 14);
        const cx = (top[0][0] + top[2][0]) / 2;
        const cy = (top[0][1] + top[2][1]) / 2;
        ctx.fillStyle = shade(base, 1 + 0.08 * e);
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineJoin = "round";
        ctx.lineWidth = r * 2;
        const span = Math.max(1, Math.hypot(top[2][0] - top[0][0], top[2][1] - top[0][1]));
        const ins = Math.min(0.45, (2.83 * r) / span);
        ctx.beginPath();
        top.forEach(([x, y], j) => {
          const px = x + (cx - x) * ins;
          const py = y + (cy - y) * ins;
          if (j) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (e > 0.2 && c.v > 0) {
          ctx.globalAlpha = gl * 0.55 * e;
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(top[3][0], top[3][1]);
          ctx.lineTo(top[0][0], top[0][1]);
          ctx.lineTo(top[1][0], top[1][1]);
          ctx.stroke();
        }
        if (i === st.hover) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = "#1d1d1f";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          top.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      geom.current = { tops, sides, order };

      ctx.globalAlpha = 1;

      const hv = st.hover;
      if (hv != null && tops[hv]) {
        const tp = tops[hv];
        const tx = (tp[0][0] + tp[1][0] + tp[2][0] + tp[3][0]) / 4;
        const ty = Math.min(tp[0][1], tp[1][1], tp[2][1], tp[3][1]);
        tipPos.current = { x: tx, y: ty };
        tipEl.current?.style.setProperty("transform", `translate(${tx}px, ${ty - 8}px) translate(-50%, -100%)`);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [inView, showCanvas, P, yaw, pitch, zoom, tYaw, tPitch, tZoom, reduce]);

  // ------------------------------------------------------------ orbit: drag to turn and tilt, wheel or buttons to zoom
  const pickAt = (x: number, y: number) => {
    const { tops, sides, order } = geom.current;
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      if (tops[i] && inPoly(x, y, tops[i])) return i;
      for (const q of sides[i] ?? []) if (inPoly(x, y, q)) return i;
    }
    return null;
  };
  type Drag = { x: number; y: number; yaw: number; pitch: number; id: number; moved: boolean; t: number; v: number };
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; zoom: number } | null>(null);
  const setHoverCell = (i: number | null) => {
    setHover((h) => {
      if (i != null && i !== h) sfx.tick({ freq: 2200 + cells[i].lvl * 300, gain: 0.03 });
      return i;
    });
    setTip(i == null ? null : { x: 0, y: 0 });
  };
  const setZoom = (z: number) => {
    tZoom.set(clamp(z, 0.6, 2.6));
    setMoved(true);
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (sky && pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      setZoom((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.d);
      return;
    }
    const dg = drag.current;
    if (dg && dg.id === e.pointerId && sky) {
      const dx = e.clientX - dg.x;
      const dy = e.clientY - dg.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dg.moved = true;
      if (dg.moved) {
        const now = performance.now();
        // the near side follows the pointer, as in any 3D model viewer: drag right, the front moves right
        const ny = dg.yaw - dx * 0.28;
        const instant = ((ny - tYaw.get()) / Math.max(1, now - dg.t)) * 1000;
        dg.v = dg.v * 0.7 + instant * 0.3;
        dg.t = now;
        tYaw.set(ny);
        tPitch.set(clamp(dg.pitch - dy * 0.22, 15 - PITCH, 82 - PITCH));
        setMoved(true);
        setHoverCell(null);
        return;
      }
    }
    if (e.pointerType === "mouse" || !sky) setHoverCell(pickAt(e.clientX - r.left, e.clientY - r.top));
  };
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    touched.current = true;
    if (!sky) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: tZoom.get() };
      drag.current = null;
      return;
    }
    drag.current = {
      x: e.clientX, y: e.clientY, yaw: tYaw.get(), pitch: tPitch.get(), id: e.pointerId, moved: false,
      t: performance.now(), v: 0,
    };
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const dg = drag.current;
    drag.current = null;
    if (!dg || dg.id !== e.pointerId) return;
    if (dg.moved) {
      // a short, gentle coast if it was let go while moving; none if the pointer had stopped
      const v = performance.now() - dg.t > 80 ? 0 : clamp(dg.v, -300, 300);
      tYaw.set(tYaw.get() + v * 0.12);
    } else {
      const r = boxRef.current?.getBoundingClientRect();
      if (r) setHoverCell(pickAt(e.clientX - r.left, e.clientY - r.top));
    }
  };
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !sky) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      touched.current = true;
      tZoom.set(clamp(tZoom.get() * Math.exp(-ev.deltaY * 0.0012), 0.6, 2.6));
      setMoved(true);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [sky, tZoom]);
  const onKey = (e: RKeyboardEvent<HTMLDivElement>) => {
    const n = cells.length;
    let i = hover ?? n - 1;
    if (e.key === "ArrowLeft") i -= R;
    else if (e.key === "ArrowRight") i += R;
    else if (e.key === "ArrowUp") i -= 1;
    else if (e.key === "ArrowDown") i += 1;
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = n - 1;
    else if (e.key === "Escape") return setHoverCell(null);
    else if (sky && (e.key === "+" || e.key === "=")) return setZoom(tZoom.get() * 1.2);
    else if (sky && e.key === "-") return setZoom(tZoom.get() / 1.2);
    else return;
    e.preventDefault();
    touched.current = true;
    setHoverCell(clamp(i, 0, n - 1));
  };

  // ------------------------------------------------------------ autoplay: a short guided tour until someone touches it
  const ap = useRef({ go, setFocus });
  ap.current = { go, setFocus };
  useEffect(() => {
    if (!autoplay || !inView || reduce) return;
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let sway: { stop: () => void } | null = null;
    const at = (ms: number, f: () => void) => timers.push(setTimeout(() => alive && !touched.current && f(), ms));
    const loop = () => {
      at(2600, () => ap.current.go("sky"));
      at(4800, () => (sway = animate(tYaw, [0, 35, -25, 0], { duration: 8, ease: "easeInOut" })));
      at(6800, () => ap.current.setFocus("peak"));
      at(9000, () => ap.current.setFocus("spike"));
      at(11400, () => ap.current.setFocus(null));
      at(13200, () => ap.current.go("grid"));
      at(15000, () => ap.current.setFocus("top"));
      at(17000, () => ap.current.setFocus(null));
      at(18400, () => ap.current.go("bars"));
      at(18400, loop);
    };
    loop();
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      sway?.stop();
    };
  }, [autoplay, inView, reduce, tYaw]);

  const hc = hover != null ? cells[hover] : null;
  const spikeCell = cells[spike.i];
  const chips: { id: Exclude<Focus, null>; label: string; value: string }[] = [
    { id: "peak", label: "Peak", value: `${to12(cols[peakCol.c])} · ${money(peakCol.v)}` },
    { id: "top", label: "Top product", value: `${rows[topRow.r]?.short} · ${money(topRow.v)}` },
    {
      id: "spike",
      label: "Biggest spike",
      value: `${rows[spikeCell.d]?.short} ${to12(cols[spikeCell.w])} · ${spike.lift.toFixed(1)}×`,
    },
  ];
  // with one row (totals only) the product chips have nothing to point at
  const visibleChips = view === "bars" ? [] : R > 1 ? chips : chips.filter((c) => c.id === "peak");
  const camBtn =
    "grid h-8 min-w-8 place-items-center rounded-full bg-white/90 px-2 text-[13px] font-semibold text-[#1d1d1f] shadow-[0_0_0_1px_rgba(0,0,0,.06),0_2px_6px_rgba(0,0,0,.08)] backdrop-blur outline-none hover:bg-white focus-visible:ring-2 focus-visible:ring-[#0071e3]/60";

  return (
    <div
      ref={rootRef}
      className={`relative w-full max-w-[980px] overflow-hidden rounded-[28px] bg-white text-[#1d1d1f] shadow-[0_0_0_1px_rgba(0,0,0,.05),0_24px_48px_-28px_rgba(0,0,0,.35)] ${narrow ? "p-4" : "p-6"} ${className}`}
      style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Inter, system-ui, sans-serif" }}
      onPointerDownCapture={() => (touched.current = true)}
      onKeyDownCapture={() => (touched.current = true)}
    >
      <header className={`flex justify-between gap-3 ${narrow ? "flex-col" : "items-start"}`}>
        <div className="min-w-0">
          <h3 className={`truncate font-semibold tracking-[-0.022em] ${narrow ? "text-[19px]" : "text-[22px]"}`}>{title}</h3>
          {subtitle && <p className="truncate text-[13px] text-[#6e6e73]">{subtitle}</p>}
        </div>
        <div
          role="radiogroup"
          aria-label="View"
          className="relative flex shrink-0 self-start rounded-full bg-[#f2f2f4] p-[3px] shadow-[inset_0_1px_2px_rgba(0,0,0,.06)]"
        >
          {VIEWS.map((o, idx) => {
            const active = o.id === view;
            return (
              <button
                key={o.id}
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => go(o.id)}
                onKeyDown={(e) => {
                  const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                  if (!dir) return;
                  e.preventDefault();
                  const next = (idx + dir + VIEWS.length) % VIEWS.length;
                  go(VIEWS[next].id);
                  (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                }}
                className={`relative z-0 flex items-center gap-1.5 rounded-full px-3 py-[5px] text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#0071e3]/60 ${active ? "text-[#1d1d1f]" : "text-[#6e6e73] hover:text-[#1d1d1f]"}`}
              >
                {active && (
                  <motion.span
                    layoutId={`${uid}-seg`}
                    className="absolute inset-0 -z-10 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.12),0_3px_8px_-2px_rgba(0,0,0,.12)]"
                    transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }}
                  />
                )}
                {o.label}
              </button>
            );
          })}
        </div>
      </header>

      {view === "bars" ? (
        <div className="-mx-4 mt-1" style={{ height: narrow ? 300 : 350 }}>
          <HoverTraceBarChart
            data={cols.map((c, i) => ({
              label: c,
              value: colSum[i],
              detail: `${colOrders[i]} orders · ${colUnits[i]} units`,
            }))}
            valueCaption="Sales in these 10 minutes"
            categoryCaption="Time (Eastern)"
            formatCategory={(d) => `${to12(d.label)}–${to12(addMinutes(d.label, colMinutes))}`}
            tickFormatter={(l) => to12(l)}
            tickInterval={narrow ? 5 : 2}
            colors={{ light: ["#257de0"], dark: ["#338ced"] }}
          />
        </div>
      ) : (
        <motion.div
          ref={boxRef}
          tabIndex={0}
          role="img"
          aria-label={`${title}: GMV by product and ${colMinutes}-minute block. Use the arrow keys to read each cell${sky ? "; drag to turn and tilt, scroll to zoom" : ""}.`}
          className={`relative mt-4 select-none rounded-[18px] outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/50 ${sky ? "cursor-grab touch-none active:cursor-grabbing" : "cursor-default touch-pan-y"}`}
          style={{ height: H }}
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={seen ? { opacity: 1, y: 0 } : undefined}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            pinch.current = null;
            drag.current = null;
          }}
          onPointerLeave={(e) => e.pointerType === "mouse" && !drag.current && setHoverCell(null)}
          onKeyDown={onKey}
          onDoubleClick={() => sky && resetCamera()}
          onBlur={() => setHoverCell(null)}
        >
          <canvas ref={cvRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
          <div
            ref={tipEl}
            className="pointer-events-none absolute left-0 top-0 z-10"
            style={{ transform: `translate(${tipPos.current.x}px, ${tipPos.current.y - 8}px) translate(-50%, -100%)` }}
          >
            <AnimatePresence>
              {hc && tip && (
                <motion.div
                  key="tip"
                  className="whitespace-nowrap rounded-[11px] bg-[#1d1d1f]/90 px-2.5 py-1.5 text-white shadow-[0_8px_20px_-8px_rgba(0,0,0,.5)] backdrop-blur-md"
                  initial={{ opacity: 0, y: 4, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                >
                  <span className="block text-[13px] font-semibold tabular-nums">
                    {hc.v === 0 ? "No sales" : money(hc.v)}
                    {R > 1 && ` · ${rows[hc.d]?.name}`}
                  </span>
                  <span className="block text-[11px] text-white/60">
                    {to12(cols[hc.w])}–{to12(addMinutes(cols[hc.w], colMinutes))} · {hc.meta.orders} orders · {hc.meta.units} units
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <AnimatePresence>
            {sky && (
              <motion.div
                key="cam"
                className="absolute right-1 top-1 z-20 flex items-center gap-1.5"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ delay: reduce ? 0 : 0.6, duration: 0.25 }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button type="button" aria-label="Zoom out" className={camBtn} onClick={() => setZoom(tZoom.get() / 1.25)}>
                  −
                </button>
                <button type="button" aria-label="Zoom in" className={camBtn} onClick={() => setZoom(tZoom.get() * 1.25)}>
                  +
                </button>
                <button
                  type="button"
                  aria-label="Reset view"
                  className={`${camBtn} px-3 text-[12px] transition-opacity ${moved ? "opacity-100" : "pointer-events-none opacity-0"}`}
                  onClick={() => resetCamera()}
                >
                  Reset
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {sky && !moved && (
              <motion.p
                key="hint"
                className="pointer-events-none absolute left-1 top-1 z-20 rounded-full bg-white/85 px-2.5 py-1 text-[11.5px] text-[#6e6e73] backdrop-blur"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ delay: reduce ? 0 : 1.6, duration: 0.3 }}
              >
                {narrow ? "Drag to orbit · pinch to zoom" : "Drag to orbit · scroll to zoom · double-click to reset"}
              </motion.p>
            )}
          </AnimatePresence>
        </motion.div>
      )}

      <div className={`mt-4 flex flex-wrap items-center gap-2 ${narrow ? "" : "justify-between"}`}>
        <div className="flex flex-wrap gap-2">
          {visibleChips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={focus === c.id}
              aria-label={`${c.label}: ${c.value}`}
              onPointerEnter={(e) => e.pointerType === "mouse" && setFocus(c.id)}
              onPointerLeave={(e) => e.pointerType === "mouse" && setFocus(null)}
              onFocus={() => setFocus(c.id)}
              onBlur={() => setFocus(null)}
              onClick={() => setFocus((s) => (s === c.id ? null : c.id))}
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#0071e3]/60 ${focus === c.id ? "bg-[#1d1d1f] text-white" : "bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#ececef]"}`}
            >
              <span className={focus === c.id ? "text-white/70" : "text-[#6e6e73]"}>{c.label}</span>
              <span className="font-semibold tabular-nums">{c.value}</span>
            </button>
          ))}
        </div>
        {!narrow && view !== "bars" && (
          <div className="flex items-center gap-1.5 text-[11.5px] text-[#86868b]" aria-hidden="true">
            Less
            {palette.map((c) => (
              <span key={c} className="h-[11px] w-[11px] rounded-[3px]" style={{ background: c }} />
            ))}
            More GMV
          </div>
        )}
      </div>
    </div>
  );
}
