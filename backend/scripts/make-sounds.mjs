// Synthesises every sound of the library from nothing: no samples, so nothing here belongs to anyone else.
// node scripts/make-sounds.mjs <out folder> <list.json> [part of a name]   (needs ffmpeg on the PATH or FFMPEG=<path>)
import { execFile, fork } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
const run = promisify(execFile), FF = process.env.FFMPEG || 'ffmpeg';
const [out, listFile, only = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SR = 44100, TAU = Math.PI * 2;
let seed = 1;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const noise = () => rnd() * 2 - 1;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const expo = (a, b, t) => a * Math.pow(b / a, clamp(t));
const hit = (t, tau) => (t < 0 ? 0 : Math.exp(-t / tau) * Math.min(1, t / 0.002));
const bell = (t, d, p = 0.5, k = 2) => (t <= 0 || t >= d ? 0 : Math.pow(t / d < p ? t / d / p : (1 - t / d) / (1 - p), k));
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
/** State variable filter, the frequency may change every sample. */
const filter = (q = 0.7) => { let a = 0, b = 0; return (x, f, mode = 'lp') => {
  const g = Math.tan(Math.PI * clamp(f, 10, SR * 0.45) / SR), k = 1 / q, h = (x - a * (g + k) - b) / (1 + g * (g + k));
  const bp = g * h + a; a = g * h + bp; const lp = g * bp + b; b = g * bp + lp; return mode === 'lp' ? lp : mode === 'bp' ? bp * k : h; }; };
const osc = (shape = 'sin', start = 0) => { let p = start; return (f) => { p = (p + f / SR) % 1; if (p < 0) p += 1;
  return shape === 'sin' ? Math.sin(p * TAU) : shape === 'saw' ? p * 2 - 1 : shape === 'sq' ? (p < 0.5 ? 1 : -1) : 1 - 4 * Math.abs(p - 0.5); }; };
const buffer = (seconds) => [new Float32Array(Math.ceil(seconds * SR)), new Float32Array(Math.ceil(seconds * SR))];
/** make(channel) gives a function of the time in seconds. The noise differs per channel, which makes it wide. */
const render = (seconds, make, { pan } = {}) => { const b = buffer(seconds); for (let c = 0; c < 2; c++) { const f = make(c);
  for (let i = 0; i < b[0].length; i++) { const t = i / SR; b[c][i] = f(t) * (pan ? Math.sqrt(clamp(c ? 0.5 + pan(t) / 2 : 0.5 - pan(t) / 2)) * 1.41 : 1); } } return b; };
const reverb = (b, wet = 0.3, size = 0.8, wrap = false) => { const r = b.map((x) => x.slice());
  for (let c = 0; c < 2; c++) { const combs = [1557, 1617, 1491, 1422, 1277, 1356].map((n) => ({ d: new Float32Array(n + c * 23), i: 0, s: 0 })), ap = [225, 556, 441].map((n) => ({ d: new Float32Array(n + c * 23), i: 0 }));
    for (let round = wrap ? 0 : 1; round < 2; round++) for (let i = 0; i < b[c].length; i++) { let o = 0;
      for (const k of combs) { const y = k.d[k.i]; k.s = y * 0.75 + k.s * 0.25; k.d[k.i] = b[c][i] * 0.2 + k.s * (0.7 + 0.28 * size); k.i = (k.i + 1) % k.d.length; o += y; }
      for (const k of ap) { const y = k.d[k.i], v = o + y * 0.5; k.d[k.i] = v; k.i = (k.i + 1) % k.d.length; o = y - v * 0.5; }
      if (round) r[c][i] = b[c][i] + o * wet; } } return r; };
const add = (into, from, at, gain = 1, pan = 0, wrap = false) => { const s = Math.round(at * SR); for (let c = 0; c < 2; c++) { const g = gain * Math.min(1, c ? 1 + pan : 1 - pan), n = into[c].length;
  for (let i = 0; i < from[c].length; i++) { const k = s + i; if (k < n) into[c][k] += from[c][i] * g; else if (wrap) into[c][k % n] += from[c][i] * g; else break; } } return into; };
const cut = (b, wrap) => { let peak = 0; for (const x of b) for (const v of x) peak = Math.max(peak, Math.abs(v)); const n = b[0].length;
  // Loud, dense sounds are held at -13 dB so that no item jumps out at the listener.
  let sum = 0; for (const x of b) for (const v of x) sum += v * v; const g = Math.min(0.84 / (peak || 1), 0.224 / (Math.sqrt(sum / n / 2) || 1));
  return b.map((x) => x.map((v, i) => v * g * (wrap ? 1 : Math.min(1, (n - i) / (SR * 0.02))))); };
const later = (seconds, list) => list.reduce((b, [at, s, g = 1, p = 0]) => add(b, s, at, g, p), buffer(seconds));

// ---------------------------------------------------------------- effects
const S = []; const sfx = (category, name, description, make) => S.push({ category, name, description, make });
const whoosh = (d, lo, hi, o = {}) => { const { q = 1.4, peak = 0.55, dir = 1, tone = 0 } = o; return render(d, () => { const f = filter(q), g = filter(0.7), s = osc();
  return (t) => { const e = bell(t, d, peak, 2.2), fr = mix(lo, hi, bell(t, d, peak, 1)); return (f(noise(), fr, 'bp') + g(noise(), fr * 0.4) * 0.35 + tone * s(fr * 0.35)) * e; }; }, { pan: (t) => dir * mix(-0.85, 0.85, t / d) }); };
sfx('Whoosh', 'Whoosh Fast', 'For a quick cut.', () => whoosh(0.45, 300, 3200));
sfx('Whoosh', 'Whoosh Soft', 'Gentle air for slides.', () => whoosh(0.9, 200, 1300, { q: 0.8 }));
sfx('Whoosh', 'Whoosh Deep', 'Low and heavy.', () => whoosh(1.1, 70, 520, { q: 1.1, tone: 0.25 }));
sfx('Whoosh', 'Whoosh Reverse', 'Grows and stops at the cut.', () => whoosh(0.9, 200, 4200, { peak: 0.94 }));
sfx('Whoosh', 'Whoosh Long', 'For a slow camera move.', () => reverb(whoosh(2.2, 150, 1800, { q: 0.9 }), 0.25));
sfx('Whoosh', 'Double Swish', 'Left, then right.', () => later(0.8, [[0, whoosh(0.35, 500, 4500)], [0.28, whoosh(0.4, 500, 5200, { dir: -1 })]]));
sfx('Whoosh', 'Sword Swing', 'Thin and sharp.', () => whoosh(0.32, 1800, 7800, { q: 5 }));
sfx('Whoosh', 'Whip Pan', 'With a crack at the end.', () => later(0.6, [[0, whoosh(0.4, 400, 5000, { peak: 0.85 })], [0.34, render(0.15, () => (t) => noise() * hit(t, 0.012))]]));
sfx('Whoosh', 'Paper Slide', 'Paper over a table.', () => render(0.6, () => { const f = filter(0.6); return (t) => f(noise(), 5200, 'bp') * bell(t, 0.6, 0.4, 1) * (0.6 + 0.4 * noise()); }));
const boom = (d, f0, f1, o = {}) => reverb(render(d, () => { const s = osc(), n = filter(0.7); return (t) => { const body = s(expo(f0, f1, t / 0.35)) * Math.exp(-t / (o.tau || d / 5)); return Math.tanh((body * 1.6 + n(noise(), expo(o.noise || 2500, 120, t / 0.4)) * Math.exp(-t / 0.09) * (o.crack ?? 0.8)) * (o.drive || 1.4)); }; }), o.wet ?? 0.35, o.size ?? 0.85);
sfx('Impact', 'Cinematic Boom', 'Trailer hit with a long tail.', () => boom(3.5, 120, 30));
sfx('Impact', 'Deep Hit', 'Very low, no crack.', () => boom(2.5, 80, 26, { crack: 0.2 }));
sfx('Impact', 'Punch', 'A body blow.', () => boom(0.4, 220, 50, { tau: 0.07, wet: 0.05, drive: 2.5 }));
sfx('Impact', 'Title Slam', 'When letters land.', () => boom(1.4, 200, 42, { tau: 0.2, noise: 6000, crack: 1.4 }));
sfx('Impact', 'Metal Hit', 'A struck steel door.', () => reverb(render(2, () => { const o = [211, 347, 523, 797, 1121, 1733].map((f) => [f, osc()]); return (t) => o.reduce((a, [f, s], i) => a + s(f) * Math.exp(-t * (1.4 + i * 1.1)), 0) * 0.3 + noise() * hit(t, 0.015); }), 0.4));
sfx('Impact', 'Glass Break', 'Shards on the floor.', () => { const b = render(1.6, () => { const f = filter(1); return (t) => f(noise(), 5500, 'hp') * hit(t, 0.07); }); for (let i = 0; i < 38; i++) { const f = 2200 + rnd() * 6500; add(b, render(0.3, () => { const s = osc(); return (t) => s(f) * hit(t, 0.03 + rnd() * 0.0001); }), 0.02 + rnd() * rnd() * 1.1, 0.35 * rnd(), noise()); } return reverb(b, 0.2); });
sfx('Impact', 'Wood Knock', 'Knuckles on a door.', () => later(0.9, [0, 0.2, 0.4].map((at) => [at, render(0.2, () => { const a = osc(), c = osc(); return (t) => (a(230) + 0.5 * c(610)) * hit(t, 0.025); })])));
sfx('Impact', 'Explosion', 'Fire and rumble.', () => reverb(render(3.6, () => { const f = filter(0.8), r = filter(0.7); return (t) => Math.tanh((f(noise(), expo(4200, 90, t / 1.4)) * Math.exp(-t / 0.7) * 2.4 + r(noise(), 70) * Math.exp(-t / 1.3) * 5) * 1.6); }), 0.3, 0.95));
sfx('Impact', 'Thunder', 'A strike and its roll.', () => reverb(render(5, () => { const f = filter(0.7), g = filter(0.7); let k = 0; return (t) => { k = k * 0.9998 + noise() * 0.004; return Math.tanh(f(noise(), expo(3800, 60, t / 1.8)) * (hit(t, 0.35) + 0.5 * bell(t - 0.5, 1.8, 0.2) + 0.35 * bell(t - 1.7, 3, 0.25)) * 2.6 + g(k * 8, 90) * bell(t, 5, 0.2)); }; }), 0.4, 0.98));
const riser = (d, make) => reverb(render(d, make), 0.25);
sfx('Riser', 'Tension Riser', 'Climbs for four seconds.', () => riser(4, () => { const f = filter(2), a = osc('saw'), b = osc('saw', 0.3); return (t) => { const p = t / 4; return (f(noise(), expo(200, 7000, p), 'bp') + 0.35 * f(a(expo(70, 560, p)) + b(expo(70.8, 566, p)), expo(300, 6000, p))) * p * p * (t > 3.97 ? (4 - t) / 0.03 : 1); }; }));
sfx('Riser', 'Short Riser', 'One second to the drop.', () => riser(1.2, () => { const f = filter(2.5), s = osc('saw'); return (t) => { const p = t / 1.2; return (f(noise(), expo(400, 9000, p), 'bp') + 0.2 * s(expo(120, 960, p))) * p * p; }; }));
sfx('Riser', 'Siren Riser', 'A wailing climb.', () => riser(3, () => { const s = osc('sq'), f = filter(1); return (t) => f(s(expo(180, 1400, t / 3) * (1 + 0.04 * Math.sin(TAU * (3 + t * 5) * t))), 2600) * (t / 3) * 0.7; }));
sfx('Riser', 'Downlifter', 'Falls after the drop.', () => riser(3, () => { const f = filter(2); return (t) => f(noise(), expo(8000, 120, t / 3), 'bp') * Math.pow(1 - t / 3, 1.3); }));
sfx('Riser', 'Drum Roll', 'A snare roll before a reveal.', () => { const b = buffer(3); for (let t = 0, i = 0; t < 2.75; t += 0.052, i++) add(b, render(0.12, () => { const f = filter(0.8), s = osc(); return (x) => (f(noise(), 3200, 'bp') + 0.4 * s(190)) * hit(x, 0.03); }), t + rnd() * 0.004, 0.25 + 0.75 * (t / 2.75) ** 2, noise() * 0.2); return reverb(add(b, boom(0.25, 160, 50, { tau: 0.08, wet: 0 }), 2.76), 0.15, 0.5); });
sfx('Riser', 'Heartbeat', 'Slow beats for suspense.', () => later(4, [0, 0.26, 1, 1.26, 2, 2.26, 3, 3.26].map((at, i) => [at, render(0.4, () => { const s = osc(); return (t) => s(expo(i % 2 ? 62 : 74, 38, t / 0.12)) * hit(t, 0.09); }), i % 2 ? 0.7 : 1])));
const ping = (f, d, tau, o = {}) => render(d, () => { const a = osc(), b = osc(), m = osc(); return (t) => a(f + (o.fm || 0) * f * m(f * (o.ratio || 2)) * Math.exp(-t / (tau * 0.6))) * hit(t, tau) + (o.over || 0) * b(f * 2.01) * hit(t, tau * 0.5); });
sfx('Interface', 'Click', 'A button.', () => ping(1500, 0.08, 0.008, { over: 0.6 }));
sfx('Interface', 'Soft Tap', 'A quiet tap.', () => ping(620, 0.12, 0.015));
sfx('Interface', 'Pop', 'A bubble pops.', () => render(0.14, () => { const s = osc(); return (t) => s(expo(320, 1250, t / 0.06)) * hit(t, 0.028); }));
sfx('Interface', 'Pop Low', 'A round, low pop.', () => render(0.2, () => { const s = osc(); return (t) => s(expo(150, 520, t / 0.09)) * hit(t, 0.045); }));
sfx('Interface', 'Notification', 'Two friendly notes.', () => reverb(later(1.1, [[0, ping(midi(76), 0.7, 0.16, { over: 0.3 })], [0.13, ping(midi(83), 0.9, 0.24, { over: 0.3 })]]), 0.2));
sfx('Interface', 'Message Sent', 'Up and away.', () => render(0.35, () => { const s = osc(); return (t) => s(expo(500, 1500, t / 0.22)) * bell(t, 0.35, 0.25, 1); }));
sfx('Interface', 'Success', 'Three rising notes.', () => reverb(later(1.5, [72, 76, 79, 84].map((n, i) => [i * 0.09, ping(midi(n), 1, 0.25, { over: 0.4 })])), 0.25));
sfx('Interface', 'Error', 'Two low buzzes.', () => later(0.55, [0, 0.2].map((at) => [at, render(0.15, () => { const s = osc('sq'), f = filter(); return (t) => f(s(150), 1400) * bell(t, 0.15, 0.1, 0.4); })])));
sfx('Interface', 'Toggle', 'Switch on.', () => later(0.2, [[0, ping(900, 0.08, 0.01)], [0.06, ping(1350, 0.1, 0.014)]]));
sfx('Interface', 'Typing', 'Keys on a keyboard.', () => { const b = buffer(2.4); for (let t = 0.02; t < 2.25; t += 0.07 + rnd() * 0.11) { const f = 1700 + rnd() * 1500; add(b, render(0.05, () => { const g = filter(2); return (x) => g(noise(), f, 'bp') * hit(x, 0.006); }), t, 0.5 + rnd() * 0.5, noise() * 0.3); } return b; });
sfx('Interface', 'Typewriter Key', 'One key with its bell of metal.', () => later(0.25, [[0, render(0.1, () => { const f = filter(1.5); return (t) => f(noise(), 2600, 'bp') * hit(t, 0.01); })], [0.012, ping(3100, 0.15, 0.02), 0.3], [0.07, render(0.05, () => (t) => noise() * hit(t, 0.004)), 0.4]]));
sfx('Interface', 'Digital Count', 'Numbers run up.', () => later(1.3, [...Array(18)].map((_, i) => [i * 0.065, ping(700 + i * 45, 0.05, 0.012, { over: 0.4 }), 0.7])));
sfx('Camera', 'Shutter', 'A camera takes a photo.', () => later(0.35, [[0, render(0.06, () => { const f = filter(1); return (t) => f(noise(), 3800, 'bp') * hit(t, 0.008); })], [0.09, render(0.1, () => { const f = filter(1.2); return (t) => f(noise(), 2300, 'bp') * hit(t, 0.016); })]]));
sfx('Camera', 'Flash Charge', 'The flash whines up.', () => render(1.4, () => { const s = osc(); return (t) => s(expo(2500, 9500, t / 1.4)) * bell(t, 1.4, 0.8, 1) * 0.5; }));
sfx('Camera', 'Film Projector', 'An old reel turns.', () => { const b = render(3, () => { const f = filter(); return () => f(noise(), 900) * 0.12; }); for (let t = 0; t < 2.95; t += 1 / 18) add(b, render(0.04, () => { const f = filter(2); return (x) => f(noise(), 1900, 'bp') * hit(x, 0.006); }), t, 0.8 + 0.2 * rnd()); return b; });
sfx('Camera', 'Tape Rewind', 'Back to the start.', () => render(1.6, () => { const s = osc('saw'), f = filter(3); return (t) => f(s(expo(900, 2600, t / 1.4) * (1 + 0.06 * Math.sin(TAU * 27 * t))) + 0.5 * noise(), 2600, 'bp') * bell(t, 1.6, 0.15, 0.3); }));
sfx('Camera', 'Tape Stop', 'The music runs down.', () => render(1.1, () => { const a = osc('saw'), c = osc('saw'), f = filter(1); return (t) => { const v = Math.max(0.001, 1 - t / 1); return f(a(220 * v) + c(330 * v), 2400 * v + 50) * Math.min(1, v * 4); }; }));
sfx('Camera', 'Vinyl Scratch', 'Stop! Wait.', () => render(0.6, () => { const f = filter(4), s = osc('saw'); return (t) => { const fr = t < 0.22 ? expo(500, 3200, t / 0.22) : expo(3200, 280, (t - 0.22) / 0.34); return (f(noise(), fr, 'bp') + 0.5 * f(s(fr * 0.5), fr)) * bell(t, 0.6, 0.3, 0.5); }; }));
sfx('Glitch', 'Glitch Burst', 'Broken data.', () => { let v = 0, n = 0, m = 0; return render(0.7, () => { v = n = 0; const s = osc('sq'); return (t) => { if (n-- <= 0) { n = 200 + rnd() * 2600; m = Math.floor(rnd() * 4); v = 90 + rnd() ** 2 * 5200; } return (m === 0 ? 0 : m === 1 ? noise() * 0.6 : s(v) * 0.6) * (t < 0.66 ? 1 : 0); }; }); });
sfx('Glitch', 'Static', 'No signal.', () => render(1.2, () => { const f = filter(0.5); return (t) => f(noise(), 4200, 'bp') * (0.8 + 0.2 * Math.sin(TAU * 50 * t)) * bell(t, 1.2, 0.03, 0.15); }));
sfx('Glitch', 'Data Stream', 'A computer thinks.', () => { let v = 1200; return render(1.6, () => { const s = osc('sq'), f = filter(); let k = -1; return (t) => { const step = Math.floor(t * 22); if (step !== k) { k = step; v = 500 * Math.pow(2, Math.floor(rnd() * 13) / 6); } return f(s(v), 3500) * 0.6 * (t * 22 % 1 < 0.7 ? 1 : 0); }; }); });
sfx('Glitch', 'Power Down', 'The machine dies.', () => render(1.6, () => { const a = osc('saw'), f = filter(2); return (t) => f(a(expo(420, 28, t / 1.5)), expo(3500, 90, t / 1.5)) * (1 - t / 1.6); }));
sfx('Glitch', 'Electric Zap', 'A short spark.', () => render(0.5, () => { const s = osc('saw'); return (t) => Math.tanh((s(110 + 900 * rnd() * Math.exp(-t * 6)) + noise() * 0.7) * 2) * hit(t, 0.12) * (rnd() > 0.15 ? 1 : 0.2); }));
sfx('Sci-Fi', 'Laser', 'Pew.', () => render(0.4, () => { const s = osc('saw'), f = filter(1); return (t) => f(s(expo(3400, 130, t / 0.3)), 6000) * hit(t, 0.11); }));
sfx('Sci-Fi', 'Laser Volley', 'Four shots.', () => { const one = render(0.3, () => { const s = osc('sq'), f = filter(); return (t) => f(s(expo(2600, 190, t / 0.2)), 5000) * hit(t, 0.07); }); return later(0.95, [0, 0.16, 0.32, 0.52].map((at, i) => [at, one, 0.9, i % 2 ? 0.4 : -0.4])); });
sfx('Sci-Fi', 'Teleport', 'Gone in light.', () => reverb(render(1.6, () => { const a = osc(), b = osc(); return (t) => (a(expo(200, 3000, t / 1.2) * (1 + 0.2 * Math.sin(TAU * 34 * t))) + 0.5 * b(expo(401, 6100, t / 1.2))) * bell(t, 1.4, 0.6, 1); }), 0.45));
sfx('Sci-Fi', 'Spaceship Hum', 'A low engine loop.', () => render(4, (c) => { const a = osc('saw'), b = osc('saw', 0.4), f = filter(1.5); return (t) => f(a(55) + b(c ? 55.5 : 55.25), 240 + 90 * Math.sin(TAU * 0.25 * t)) * bell(t, 4, 0.5, 0.2); }));
sfx('Sci-Fi', 'Energy Charge', 'Power builds up.', () => render(2.2, () => { const a = osc('saw'), f = filter(3); return (t) => f(a(expo(60, 700, t / 2.1) * (1 + 0.02 * Math.sin(TAU * (6 + 12 * t) * t))), expo(200, 6000, t / 2.1)) * Math.min(1, t / 1.6) * (t > 2.15 ? 0 : 1); }));
sfx('Sci-Fi', 'Force Field', 'A shield takes a hit.', () => reverb(render(1.2, () => { const a = osc(), m = osc(); return (t) => a(180 + 420 * m(73)) * hit(t, 0.3); }), 0.4));
sfx('Magic', 'Magic Sparkle', 'Glitter falls.', () => { const b = buffer(2); for (let i = 0; i < 26; i++) add(b, ping(midi(84 + [0, 2, 4, 7, 9, 12, 14, 16][Math.floor(rnd() * 8)]), 0.7, 0.13, { over: 0.3 }), i * 0.045 + rnd() * 0.03, 0.4 + 0.4 * rnd(), noise() * 0.8); return reverb(b, 0.4); });
sfx('Magic', 'Magic Chime', 'A harp run upward.', () => reverb(later(2.4, [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84].map((n, i) => [i * 0.06, ping(midi(n), 1.4, 0.35, { fm: 0.4, ratio: 3 }), 0.7, i / 6 - 0.9])), 0.45));
sfx('Magic', 'Spell Cast', 'A swirl and a burst.', () => reverb(later(2, [[0, whoosh(0.9, 300, 4200, { q: 4, peak: 0.9 })], [0.75, ping(midi(88), 1, 0.4, { fm: 1.2, ratio: 1.41 }), 0.7], [0.75, boom(0.8, 140, 50, { tau: 0.15, wet: 0 }), 0.7]]), 0.4));
sfx('Magic', 'Dream Shimmer', 'Into a memory.', () => reverb(render(3, (c) => { const o = [72, 76, 79, 83, 86].map((n) => [midi(n), osc('sin', rnd())]); return (t) => o.reduce((a, [f, s], i) => a + s(f * (1 + 0.004 * Math.sin(TAU * (4 + i) * t + c))) * (0.5 + 0.5 * Math.sin(TAU * (0.7 + i * 0.3) * t)), 0) * bell(t, 3, 0.35, 1) * 0.3; }), 0.5));
sfx('Cartoon', 'Boing', 'A spring.', () => render(0.8, () => { const s = osc('tri'); return (t) => s(210 + 150 * Math.sin(TAU * (9 + 9 * t) * t) * Math.exp(-t * 3)) * hit(t, 0.28); }));
sfx('Cartoon', 'Slide Up', 'A slide whistle.', () => render(0.7, () => { const s = osc(); return (t) => s(expo(420, 1900, t / 0.65) * (1 + 0.012 * Math.sin(TAU * 7 * t))) * bell(t, 0.7, 0.3, 0.4); }));
sfx('Cartoon', 'Slide Down', 'Falling.', () => render(1, () => { const s = osc(); return (t) => s(expo(1900, 260, t / 0.95) * (1 + 0.015 * Math.sin(TAU * 7 * t))) * bell(t, 1, 0.2, 0.4); }));
sfx('Cartoon', 'Squeak', 'A rubber toy.', () => render(0.3, () => { const s = osc('saw'), f = filter(5); return (t) => f(s(900 + 700 * bell(t, 0.3, 0.4, 1)), 2600, 'bp') * bell(t, 0.3, 0.3, 0.5); }));
sfx('Cartoon', 'Sad Trombone', 'You lost.', () => later(3.2, [58, 57, 56, 55].map((n, i) => [i * 0.48, render(i === 3 ? 1.6 : 0.46, () => { const s = osc('saw'), f = filter(2); const d = i === 3 ? 1.6 : 0.46; return (t) => f(s(midi(n) * (1 + (i === 3 ? 0.03 : 0.004) * Math.sin(TAU * 5.5 * t))), 500 + 900 * bell(t, d, 0.2, 1)) * bell(t, d, 0.12, 0.4); })])));
sfx('Cartoon', 'Ta Da', 'The trick worked.', () => reverb(later(1.9, [[0, 0.14], [0.2, 1.5]].flatMap(([at, d]) => [60, 64, 67, 72].map((n) => [at, render(d, () => { const s = osc('saw'), f = filter(1); return (t) => f(s(midi(n)), 2600) * bell(t, d, 0.06, 0.6); }), 0.5]))), 0.3));
sfx('Cartoon', 'Bite', 'Crunch.', () => later(0.4, [0, 0.05, 0.11, 0.18].map((at) => [at, render(0.08, () => { const f = filter(1); return (t) => f(noise(), 1900, 'bp') * hit(t, 0.018); }), 0.6 + 0.4 * rnd()])));
sfx('Cartoon', 'Blink', 'Two tiny notes.', () => later(0.25, [[0, ping(1500, 0.08, 0.02)], [0.09, ping(2000, 0.1, 0.02)]]));
sfx('Game', 'Coin', 'You got one.', () => later(0.6, [[0, render(0.08, () => { const s = osc('sq'); return () => s(988) * 0.5; })], [0.08, render(0.5, () => { const s = osc('sq'); return (t) => s(1319) * 0.5 * Math.exp(-t / 0.13); })]]));
sfx('Game', 'Jump', 'Up.', () => render(0.3, () => { const s = osc('sq'); return (t) => s(expo(190, 760, t / 0.24)) * bell(t, 0.3, 0.1, 0.5) * 0.6; }));
sfx('Game', 'Level Up', 'A fast run of notes.', () => later(1, [60, 64, 67, 72, 76, 79, 84].map((n, i) => [i * 0.075, render(i === 6 ? 0.45 : 0.075, () => { const s = osc('sq'); return (t) => s(midi(n)) * 0.5 * (i === 6 ? Math.exp(-t / 0.15) : 1); })])));
sfx('Game', 'Game Over', 'Down the stairs.', () => later(1.7, [67, 64, 60, 57, 55, 48].map((n, i) => [i * 0.18, render(i === 5 ? 0.7 : 0.17, () => { const s = osc('tri'); return (t) => s(midi(n)) * (i === 5 ? Math.exp(-t / 0.25) : 1); })])));
sfx('Game', 'Hit 8-Bit', 'A small explosion.', () => { let v = 0, n = 0; return render(0.45, () => { n = 0; return (t) => { if (n-- <= 0) { n = 6 + 90 * t; v = noise(); } return v * Math.exp(-t / 0.12); }; }); });
sfx('Game', 'Countdown', 'Three, two, one, go.', () => later(3.7, [[0, 0], [1, 0], [2, 0], [3, 1]].map(([at, go]) => [at, render(go ? 0.6 : 0.18, () => { const s = osc(); return (t) => s(go ? 1320 : 660) * bell(t, go ? 0.6 : 0.18, 0.05, 0.4); })])));
const bird = (f, n) => later(0.9, [...Array(n)].map((_, i) => [i * 0.13, render(0.1, () => { const s = osc(); return (t) => s(f + 900 * Math.sin((t / 0.1) * Math.PI)) * bell(t, 0.1, 0.4, 1); })]));
sfx('Nature', 'Rain', 'Steady rain, repeats well.', () => { const b = render(6, () => { const f = filter(0.5), g = filter(0.6); return (t) => (f(noise(), 6200, 'hp') * 0.3 + g(noise(), 900, 'bp') * 0.25) * bell(t, 6, 0.5, 0.08); }); for (let i = 0; i < 260; i++) add(b, ping(1500 + rnd() * 4200, 0.03, 0.004), rnd() * 5.9, 0.15 * rnd(), noise()); return b; });
sfx('Nature', 'Wind', 'Gusts over a field.', () => render(6, () => { const f = filter(2.5); const p = rnd() * 6; return (t) => f(noise(), 420 + 260 * Math.sin(TAU * 0.21 * t + p) + 130 * Math.sin(TAU * 0.57 * t), 'bp') * (0.6 + 0.4 * Math.sin(TAU * 0.33 * t + p)) * bell(t, 6, 0.5, 0.25); }));
sfx('Nature', 'Ocean Waves', 'One wave comes and goes.', () => render(7, () => { const f = filter(0.5); return (t) => f(noise(), 350 + 2600 * bell(t, 7, 0.45, 1.5)) * (0.12 + bell(t, 7, 0.45, 1.6)) * bell(t, 7, 0.5, 0.15); }));
sfx('Nature', 'Birds', 'Morning in a garden.', () => { const b = buffer(5); for (let i = 0; i < 9; i++) add(b, bird(2400 + rnd() * 2600, 2 + Math.floor(rnd() * 4)), rnd() * 4.1, 0.3 + 0.5 * rnd(), noise() * 0.9); return reverb(b, 0.3); });
sfx('Nature', 'Night Crickets', 'A warm night.', () => { const b = buffer(5); for (const [f, r, p, g] of [[4300, 1.35, -0.6, 0.6], [4720, 1.1, 0.6, 0.45], [3900, 0.9, 0, 0.3]]) for (let t = rnd() * 0.5; t < 4.5; t += 1 / r) add(b, render(0.45, () => { const s = osc(); return (x) => s(f) * Math.max(0, Math.sin(TAU * 14 * x)) * bell(x, 0.45, 0.5, 0.6); }), t, g, p); return b; });
sfx('Nature', 'Fire Crackle', 'A camp fire.', () => { const b = render(5, () => { const f = filter(); return (t) => f(noise(), 420) * 0.28 * bell(t, 5, 0.5, 0.12); }); for (let i = 0; i < 110; i++) add(b, render(0.03, () => { const f = filter(1.5); return (t) => f(noise(), 2800, 'bp') * hit(t, 0.004); }), rnd() * 4.9, 0.9 * rnd() ** 2, noise() * 0.7); return b; });
sfx('Nature', 'Water Drop', 'One drop in a cave.', () => reverb(render(1.4, () => { const s = osc(); return (t) => s(expo(620, 1700, t / 0.05)) * hit(t, 0.035); }), 0.7, 0.95));
sfx('Nature', 'Bubbles', 'Under water.', () => { const b = buffer(2.2); for (let i = 0; i < 30; i++) { const f = 250 + rnd() * 700; add(b, render(0.12, () => { const s = osc(); return (t) => s(expo(f, f * 2.2, t / 0.1)) * bell(t, 0.12, 0.3, 1); }), rnd() * 2, 0.3 + 0.6 * rnd(), noise()); } return b; });
const alarm = (d, f) => render(d, () => { const s = osc('sq'), g = filter(); return (t) => g(s(f(t)), 3000) * 0.6 * bell(t, d, 0.5, 0.05); });
sfx('Alert', 'Alarm', 'A clock wakes you.', () => later(2, [0, 0.5, 1, 1.5].flatMap((at) => [0, 0.09, 0.18].map((k) => [at + k, ping(2100, 0.07, 0.03, { over: 0.5 })]))));
sfx('Alert', 'Police Siren', 'Up and down.', () => alarm(4, (t) => 750 + 420 * Math.sin(TAU * 0.5 * t - 1.5)));
sfx('Alert', 'Red Alert', 'The ship is hit.', () => reverb(later(2.6, [0, 0.85, 1.7].map((at) => [at, render(0.6, () => { const s = osc('saw'), f = filter(1); return (t) => f(s(expo(420, 720, t / 0.5)), 2200) * bell(t, 0.6, 0.6, 0.4); })])), 0.3));
sfx('Alert', 'Phone Ring', 'An old telephone.', () => render(2, () => { const a = osc(), b = osc(); return (t) => (a(1340) + b(1690)) * (0.5 + 0.5 * Math.sign(Math.sin(TAU * 21 * t))) * (t < 0.8 || (t > 1.1 && t < 1.9) ? 0.4 : 0); }));
sfx('Alert', 'Doorbell', 'Ding dong.', () => reverb(later(2.2, [[0, ping(midi(76), 1.5, 0.45, { over: 0.35 })], [0.55, ping(midi(72), 1.6, 0.55, { over: 0.35 })]]), 0.25));
sfx('Alert', 'School Bell', 'Class is over.', () => render(2.2, () => { const o = [1860, 2710, 3950].map((f) => [f, osc()]); return (t) => o.reduce((a, [f, s]) => a + s(f), 0) * 0.3 * (0.35 + 0.65 * Math.exp(-((t * 17) % 1) * 3)) * bell(t, 2.2, 0.4, 0.15); }));
sfx('Alert', 'Censor Beep', 'Hides a word.', () => render(0.8, () => { const s = osc(); return (t) => s(1000) * bell(t, 0.8, 0.5, 0.05); }));
sfx('Horror', 'Dark Drone', 'Something is near.', () => reverb(render(6, (c) => { const o = [36, 37, 43].map((n, i) => [midi(n) * (1 + c * 0.003), osc('saw', i * 0.3)]), f = filter(2); return (t) => f(o.reduce((a, [q, s]) => a + s(q), 0), 260 + 170 * Math.sin(TAU * 0.17 * t)) * bell(t, 6, 0.5, 0.5); }), 0.5, 0.95));
sfx('Horror', 'Jump Scare', 'Do not wear headphones.', () => reverb(render(2, () => { const o = [659, 698, 740, 988, 1047].map((f) => [f, osc('saw', rnd())]); return (t) => Math.tanh((o.reduce((a, [f, s]) => a + s(f * (1 + 0.02 * Math.sin(TAU * 11 * t))), 0) * 0.35 + noise() * 0.6 * hit(t, 0.2)) * 2) * hit(t, 0.6); }), 0.4));
sfx('Horror', 'Violin Screech', 'Short, high stabs.', () => reverb(later(2.4, [0, 0.35, 0.7, 1.05, 1.4].map((at) => [at, render(0.26, () => { const a = osc('saw'), b = osc('saw', 0.4), f = filter(2); return (t) => f(a(1760) + b(1865), 4200) * bell(t, 0.26, 0.08, 0.6); })])), 0.35));
sfx('Horror', 'Whisper Wind', 'Voices that are not there.', () => reverb(render(4, () => { const f = filter(7), g = filter(7); return (t) => (f(noise(), 750 + 350 * Math.sin(TAU * 1.7 * t), 'bp') + g(noise(), 2100 + 700 * Math.sin(TAU * 2.3 * t + 1), 'bp')) * (0.5 + 0.5 * Math.sin(TAU * 3.1 * t)) * bell(t, 4, 0.5, 0.6); }), 0.6, 0.95));
sfx('Horror', 'Door Creak', 'A door nobody oiled.', () => reverb(render(1.8, () => { const s = osc('saw'), f = filter(9); return (t) => f(s(48 + 40 * Math.sin(t * 2.2) + 14 * noise()), 850 + 500 * Math.sin(t * 2.8), 'bp') * bell(t, 1.8, 0.4, 0.5); }), 0.3));
sfx('Crowd', 'Applause', 'A full hall claps.', () => { const one = [...Array(12)].map(() => { const f0 = 900 + rnd() * 1300; return render(0.05, () => { const f = filter(1.4); return (t) => f(noise(), f0, 'bp') * hit(t, 0.009); }); }); const b = buffer(4); for (let i = 0; i < 1500; i++) { const t = rnd() * 3.9; add(b, one[i % 12], t, rnd() * bell(t + 0.05, 4, 0.35, 0.5), noise()); } return reverb(b, 0.25); });
sfx('Crowd', 'Clap Once', 'One pair of hands.', () => reverb(later(0.6, [0, 0.011, 0.022].map((at) => [at, render(0.2, () => { const f = filter(1.3); return (t) => f(noise(), 1350, 'bp') * hit(t, at > 0.02 ? 0.045 : 0.006); })])), 0.2));
sfx('Crowd', 'Clap Rhythm', 'Clap along.', () => { const c = render(0.18, () => { const f = filter(1.2); return (t) => f(noise(), 1400, 'bp') * hit(t, 0.035); }); return reverb(later(2.1, [0, 0.5, 0.75, 1, 1.5].flatMap((at) => [0, 1, 2, 3, 4].map(() => [at + rnd() * 0.02, c, 0.4 + rnd() * 0.4, noise() * 0.7]))), 0.2); });
sfx('Clock', 'Clock Ticking', 'Time runs.', () => later(4, [0, 1, 2, 3].flatMap((s) => [[s, ping(2600, 0.04, 0.006)], [s + 0.5, ping(1900, 0.04, 0.006), 0.8]])));
sfx('Clock', 'Fast Ticking', 'Almost out of time.', () => later(3, [...Array(24)].map((_, i) => [i * 0.125, ping(i % 2 ? 1900 : 2600, 0.04, 0.006), 0.5 + i / 48])));
sfx('Money', 'Cash Register', 'Sold!', () => later(1.2, [[0, render(0.1, () => { const f = filter(1); return (t) => f(noise(), 1500, 'bp') * hit(t, 0.02); })], [0.1, ping(2350, 1, 0.3, { over: 0.6 })], [0.16, ping(2790, 1, 0.3, { over: 0.5 }), 0.7]]));
sfx('Money', 'Coins Drop', 'Loose change.', () => { const b = buffer(1.4); for (let i = 0; i < 16; i++) add(b, ping(3200 + rnd() * 3600, 0.3, 0.05, { over: 0.6 }), 1.1 * (1 - Math.pow(1 - i / 16, 1.6)), 0.4 + 0.5 * rnd(), noise() * 0.6); return b; });

// ---------------------------------------------------------------- music
const memo = new Map(); const once = (key, make) => { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); };
const D = {
  kick: () => render(0.45, () => { const s = osc(); return (t) => Math.tanh(s(expo(150, 46, t / 0.07)) * hit(t, 0.13) * 1.8); }),
  kick808: () => render(0.9, () => { const s = osc(); return (t) => Math.tanh(s(expo(130, 41, t / 0.06)) * hit(t, 0.32) * 1.6); }),
  soft: () => render(0.35, () => { const s = osc(); return (t) => s(expo(110, 50, t / 0.06)) * hit(t, 0.1); }),
  snare: () => render(0.25, () => { const f = filter(0.8), s = osc(); return (t) => f(noise(), 2700, 'bp') * hit(t, 0.06) + 0.6 * s(expo(240, 170, t / 0.04)) * hit(t, 0.05); }),
  rim: () => render(0.1, () => { const s = osc(); return (t) => (s(820) + noise() * 0.4) * hit(t, 0.012); }),
  clap: () => later(0.25, [0, 0.01, 0.02].map((at) => [at, render(0.2, () => { const f = filter(1.2); return (t) => f(noise(), 1500, 'bp') * hit(t, at > 0.01 ? 0.05 : 0.005); })])),
  hat: () => render(0.07, () => { const f = filter(); return (t) => f(noise(), 8200, 'hp') * hit(t, 0.013) * 0.6; }),
  open: () => render(0.3, () => { const f = filter(); return (t) => f(noise(), 7400, 'hp') * hit(t, 0.085) * 0.5; }),
  shaker: () => render(0.1, () => { const f = filter(1); return (t) => f(noise(), 6400, 'bp') * bell(t, 0.1, 0.4, 1) * 0.6; }),
  dhol: () => render(0.4, () => { const s = osc(), f = filter(1); return (t) => s(expo(135, 72, t / 0.08)) * hit(t, 0.13) + f(noise(), 900, 'bp') * hit(t, 0.02); }),
  dholHi: () => render(0.18, () => { const s = osc(), f = filter(2); return (t) => s(expo(430, 330, t / 0.05)) * hit(t, 0.04) + 0.7 * f(noise(), 2400, 'bp') * hit(t, 0.012); }),
  tom: () => render(0.6, () => { const s = osc(); return (t) => Math.tanh(s(expo(120, 62, t / 0.12)) * hit(t, 0.2) * 1.8); }),
};
const I = {
  piano: (n, d) => render(d + 0.5, () => { const o = [1, 2, 3, 4, 5].map((k) => osc()); const f = midi(n); return (t) => o.reduce((a, s, i) => a + s(f * (i + 1) * (1 + 0.0004 * i * i)) * Math.exp(-t * (1.6 + i * 1.5)) / (i + 1) ** 1.3, 0) * Math.min(1, t / 0.004) * (t > d ? Math.max(0, 1 - (t - d) / 0.5) : 1); }),
  epiano: (n, d) => render(d + 0.3, () => { const a = osc(), m = osc(); const f = midi(n); return (t) => a(f + f * 1.1 * m(f) * Math.exp(-t * 4)) * Math.exp(-t * 1.5) * Math.min(1, t / 0.006) * (t > d ? Math.max(0, 1 - (t - d) / 0.3) : 1); }),
  pluck: (n) => { const f = midi(n), len = Math.max(2, Math.round(SR / f)); const line = Float32Array.from({ length: len }, () => noise()); const x = new Float32Array(Math.ceil(1.6 * SR)); let k = 0, last = 0; for (let i = 0; i < x.length; i++) { const v = line[k]; last = line[k] = (v * 0.5 + last * 0.5) * 0.9965; k = (k + 1) % len; x[i] = v * 0.9; } return [x, x]; },
  bell: (n, d) => render(d + 1, () => { const a = osc(), m = osc(); const f = midi(n); return (t) => a(f + f * 1.6 * m(f * 3.5) * Math.exp(-t * 3)) * hit(t, 0.5); }),
  square: (n, d) => render(d, () => { const s = osc('sq'), f = filter(); return (t) => f(s(midi(n) * (1 + 0.003 * Math.sin(TAU * 5 * t))), 4200) * bell(t, d, 0.03, 0.3) * 0.6; }),
  lead: (n, d) => render(d + 0.15, (c) => { const a = osc('saw'), b = osc('saw', 0.5), f = filter(1.5); return (t) => f(a(midi(n) * (c ? 1.004 : 0.997)) + b(midi(n) * 1.001), 900 + 3600 * Math.exp(-t * 3)) * bell(t, d + 0.15, 0.03, 0.4) * 0.5; }),
  flute: (n, d) => render(d + 0.1, () => { const s = osc(), o = osc(), f = filter(2); return (t) => (s(midi(n) * (1 + 0.006 * Math.sin(TAU * 5.2 * t) * clamp(t * 3))) + 0.25 * o(midi(n) * 2) + 0.18 * f(noise(), midi(n) * 2, 'bp')) * bell(t, d + 0.1, 0.12, 0.35) * 0.7; }),
  pad: (n, d) => render(d + 0.8, (c) => { const o = [0.996, 1, 1.005].map((k, i) => [k * (c ? 1.001 : 0.999), osc('saw', rnd())]), f = filter(0.8); return (t) => f(o.reduce((a, [k, s]) => a + s(midi(n) * k), 0), 700 + 500 * Math.sin((Math.PI * t) / d)) * Math.min(1, t / 0.35) * (t > d ? Math.max(0, 1 - (t - d) / 0.8) : 1) * 0.3; }),
  strings: (n, d) => render(d + 0.5, (c) => { const o = [0.997, 1.0, 1.004, 2.001].map((k) => [k, osc('saw', rnd())]), f = filter(0.8); return (t) => f(o.reduce((a, [k, s]) => a + s(midi(n) * k * (1 + 0.003 * Math.sin(TAU * 5.4 * t + c))), 0), 1900) * Math.min(1, t / 0.12) * (t > d ? Math.max(0, 1 - (t - d) / 0.5) : 1) * 0.28; }),
  bass: (n, d) => render(d + 0.05, () => { const s = osc('saw'), u = osc(), f = filter(1.4); return (t) => (f(s(midi(n)), 220 + 900 * Math.exp(-t * 9)) * 0.7 + u(midi(n)) * 0.7) * bell(t, d + 0.05, 0.02, 0.2); }),
  sub: (n, d) => render(d + 0.05, () => { const u = osc(); return (t) => Math.tanh(u(midi(n)) * 1.5) * bell(t, d + 0.05, 0.03, 0.25) * 0.8; }),
};
const CH = { m: [0, 3, 7], M: [0, 4, 7], m7: [0, 3, 7, 10], M7: [0, 4, 7, 11], s: [0, 5, 7], 7: [0, 4, 7, 10] };
/** One song: steps are sixteenths. Everything that rings over the end is added to the start, so it repeats without a gap. */
const song = (o) => { memo.clear(); const step = 60 / o.bpm / 4, bars = o.bars || 16, total = bars * 16 * step, b = buffer(total); const at = (s) => (s + (s % 2 && o.swing ? o.swing : 0)) * step;
  const put = (s, time, g, p = 0) => add(b, s, time, g, p, true);
  const amount = (bar) => bar / bars; const on = (part, bar) => { const [from, to] = (o.when || {})[part] || [0, 1]; return amount(bar) >= from && amount(bar) < to; };
  for (let bar = 0; bar < bars; bar++) { const [root, type] = o.chords[Math.floor(bar / (o.hold || 1)) % o.chords.length], notes = CH[type].map((k) => root + k);
    for (const [name, pattern, g = 1] of o.drums || []) if (on('drums', bar)) { const p = pattern.length > 16 ? pattern.slice((bar % (pattern.length / 16)) * 16) : pattern;
      for (let i = 0; i < 16; i++) if (p[i] !== '.' && p[i] !== undefined) put(once('d' + name, D[name]), bar * 16 * step + at(i), g * (p[i] === 'x' ? 1 : 0.45) * (0.93 + rnd() * 0.07), name === 'hat' ? 0.25 : name === 'shaker' ? -0.3 : 0); }
    if (o.bass && on('bass', bar)) { const [ins, p, g] = o.bass; for (let i = 0; i < 16; i++) if (p[i] !== '.') { let n = 1; while (i + n < 16 && p[i + n] === '.') n++; const k = root - 24 + { r: 0, 5: 7, 8: 12 }[p[i]]; put(once(`b${ins}${k}${n}`, () => I[ins](k, Math.min(n, 8) * step)), bar * 16 * step + at(i), g); } }
    if (o.chordsBy && on('chords', bar)) { const [ins, p, g] = o.chordsBy; for (let i = 0; i < 16; i++) if (p[i] !== '.') { let n = 1; while (i + n < 16 && p[i + n] === '.') n++; notes.forEach((k, j) => put(once(`c${ins}${k}${n}`, () => I[ins](k, n * step)), bar * 16 * step + at(i) + (o.strum || 0) * j, g, (j - 1) * 0.35)); } }
    if (o.arp && on('arp', bar)) { const [ins, order, g, up = 12] = o.arp; for (let i = 0; i < 16; i++) { const c = order[i % order.length]; if (c === '.') continue; const k = notes[+c % notes.length] + up + 12 * Math.floor(+c / notes.length); put(once(`a${ins}${k}`, () => I[ins](k, step * 2)), bar * 16 * step + at(i), g, i % 2 ? 0.4 : -0.4); } } }
  if (o.tune) { const [ins, line, g] = o.tune; let s = 0; const len = line.reduce((a, [, n]) => a + n, 0); while (s < bars * 16) for (const [n, l] of line) { if (n !== null && on('tune', Math.floor(s / 16)) && s < bars * 16) put(once(`t${ins}${n}${l}`, () => I[ins](n, l * step)), at(s), g, 0.08); s += l; if (!len) return b; } }
  return b.length && (o.wet ? reverb(b, o.wet, o.size || 0.8, true) : b); };
const music = (category, name, description, o) => S.push({ category, name, description, loop: true, make: () => song(o) });
const four = 'x...x...x...x...', back = '....x.......x...', eighth = 'x.o.x.o.x.o.x.o.', off = '..x...x...x...x.';
music('Lo-Fi', 'Rainy Window', 'Slow keys and a dusty beat.', { bpm: 76, swing: 0.28, wet: 0.18, chords: [[57, 'm7'], [62, 'm7'], [55, 'M7'], [60, 'M7']], drums: [['soft', 'x.....x.x.......'], ['snare', back, 0.45], ['hat', eighth, 0.4]], bass: ['sub', 'r.....r.5.......', 0.5], chordsBy: ['epiano', 'x.......x..x....', 0.32], tune: ['epiano', [[null, 32], [76, 4], [74, 2], [72, 6], [69, 4], [null, 16], [79, 3], [76, 3], [74, 10], [null, 16]], 0.3] });
music('Lo-Fi', 'Study Desk', 'Calm and warm.', { bpm: 82, swing: 0.25, wet: 0.2, chords: [[53, 'M7'], [52, 'm7'], [50, 'm7'], [48, 'M7']], drums: [['soft', 'x..o....x.o.....'], ['rim', back, 0.5], ['shaker', eighth, 0.4]], bass: ['sub', 'r.......r..5....', 0.5], chordsBy: ['piano', 'x......x........', 0.3], arp: ['bell', '..0...2.....1...', 0.07, 24], when: { arp: [0.25, 1] } });
music('Lo-Fi', 'Last Bus Home', 'Late and a little sad.', { bpm: 70, swing: 0.3, wet: 0.25, chords: [[50, 'm7'], [55, 'm7'], [58, 'M7'], [57, '7']], drums: [['kick', 'x.......x.o.....', 0.6], ['snare', back, 0.4], ['hat', 'x.o.x.oox.o.x.o.', 0.35]], bass: ['bass', 'r.........5.....', 0.4], chordsBy: ['epiano', 'x...............', 0.36], tune: ['flute', [[null, 64], [74, 6], [77, 4], [76, 2], [74, 4], [70, 16], [null, 32]], 0.22] });
music('Vlog', 'Sunny Walk', 'Bright and friendly.', { bpm: 108, wet: 0.12, chords: [[60, 'M'], [55, 'M'], [57, 'm'], [53, 'M']], drums: [['kick', 'x.......x.x.....', 0.8], ['clap', back, 0.5], ['shaker', 'xoxoxoxoxoxoxoxo', 0.4]], bass: ['bass', 'r..r....r..r.5..', 0.4], chordsBy: ['pluck', 'x..x..x...x.x...', 0.3], strum: 0.012, tune: ['bell', [[null, 64], [84, 4], [83, 4], [79, 8], [81, 4], [79, 4], [76, 8], [null, 32]], 0.14] });
music('Vlog', 'Coffee Morning', 'Light guitar.', { bpm: 96, wet: 0.15, chords: [[62, 'M'], [59, 'm'], [55, 'M'], [57, 'M']], drums: [['soft', 'x.....x.x.......', 0.7], ['rim', back, 0.5], ['shaker', eighth, 0.35]], bass: ['sub', 'r.......r.......', 0.45], arp: ['pluck', '0.1.2.1.3.2.1.2.', 0.32, 0], tune: ['flute', [[null, 32], [81, 4], [78, 4], [76, 8], [74, 12], [null, 4]], 0.18], when: { drums: [0.125, 1] } });
music('Vlog', 'Road Trip', 'Open windows.', { bpm: 118, wet: 0.12, chords: [[55, 'M'], [62, 'M'], [64, 'm'], [60, 'M']], drums: [['kick', four, 0.8], ['snare', back, 0.55], ['hat', eighth, 0.4]], bass: ['bass', 'r.r.r.r.r.r.r.r.', 0.35], chordsBy: ['pluck', 'x.xx.xx.x.xx.x..', 0.26], strum: 0.01, tune: ['lead', [[null, 64], [79, 8], [78, 4], [74, 4], [76, 12], [74, 4], [null, 32]], 0.13] });
music('Upbeat', 'House Party', 'Four on the floor.', { bpm: 124, wet: 0.1, chords: [[57, 'm7'], [53, 'M7'], [60, 'M'], [55, 'M']], drums: [['kick', four], ['clap', back, 0.55], ['open', off, 0.55], ['hat', 'xoxoxoxoxoxoxoxo', 0.25]], bass: ['bass', '..r...r...r..r5.', 0.5], chordsBy: ['lead', '..x..x....x..x..', 0.16], arp: ['square', '0.2.1.3.', 0.07, 12], when: { arp: [0.25, 1], bass: [0.125, 1] } });
music('Upbeat', 'Neon Drive', 'Eighties night ride.', { bpm: 112, wet: 0.2, chords: [[57, 'm'], [53, 'M'], [48, 'M'], [55, 'M']], drums: [['kick', four], ['snare', back, 0.7], ['hat', eighth, 0.4]], bass: ['bass', 'r.r.r.r.r.r.r.8.', 0.45], chordsBy: ['pad', 'x...............', 0.4], arp: ['square', '0123210301232103', 0.08, 12], tune: ['lead', [[null, 64], [76, 6], [74, 2], [72, 8], [71, 6], [72, 2], [67, 8], [null, 32]], 0.16] });
music('Upbeat', 'Sprint', 'For sport and speed.', { bpm: 140, wet: 0.1, chords: [[52, 'm'], [48, 'M'], [55, 'M'], [50, 'M']], drums: [['kick', 'x..x..x.x..x..x.'], ['snare', back, 0.75], ['hat', 'xxoxxxoxxxoxxxox', 0.35]], bass: ['bass', 'rrrrrrrrrrrrrrrr', 0.4], chordsBy: ['lead', 'x..x..x.........', 0.22], arp: ['lead', '0.1.2.1.', 0.08, 12], when: { arp: [0.5, 1] } });
music('Upbeat', 'Funky Shop', 'Quick, for product videos.', { bpm: 104, swing: 0.1, wet: 0.08, chords: [[50, 'm7'], [55, '7'], [50, 'm7'], [57, 'm7']], drums: [['kick', 'x..x....x.x...o.'], ['clap', back, 0.6], ['hat', 'xoxxxoxoxoxxxoxo', 0.35]], bass: ['bass', 'r..r.8..r.5.r.8.', 0.5], chordsBy: ['epiano', '..x...x...x..x..', 0.3], strum: 0.004 });
music('Trap', 'Night Block', 'Heavy 808 and fast hats.', { bpm: 142, wet: 0.14, hold: 2, chords: [[49, 'm'], [45, 'M'], [52, 'M'], [51, 'm']], drums: [['kick808', 'x.....x...x.....'], ['clap', '........x.......', 0.8], ['hat', 'x.x.x.x.x.xxx.x.x.x.xxxxx.x.x.x.', 0.4]], bass: ['sub', 'r.....r...r.....', 0.6], arp: ['bell', '0..2..1...3.2...', 0.16, 12] });
music('Trap', 'Phonk Run', 'Dirty cowbell.', { bpm: 130, wet: 0.1, hold: 2, chords: [[53, 'm'], [53, 'm'], [49, 'M'], [51, 'M']], drums: [['kick808', 'x..x..x...x..x..'], ['snare', back, 0.7], ['hat', 'xoxoxoxoxoxoxoxo', 0.4]], bass: ['bass', 'r..r..r...r..r..', 0.6], arp: ['square', '0..0.2..1..0.2.1', 0.2, 12] });
music('Trap', 'Cold Money', 'Slow and dark.', { bpm: 128, wet: 0.25, hold: 2, chords: [[48, 'm'], [44, 'M'], [51, 'M'], [50, 'm']], drums: [['kick808', 'x.........x.....'], ['snare', '........x.......', 0.7], ['hat', 'x.xx.xx.x.xx.xxx', 0.35]], bass: ['sub', 'r.........r.....', 0.6], chordsBy: ['strings', 'x...............', 0.24], tune: ['piano', [[null, 32], [79, 4], [75, 4], [72, 8], [74, 8], [71, 8]], 0.35] });
music('Cinematic', 'Rise Of Heroes', 'Strings and big drums.', { bpm: 90, wet: 0.35, size: 0.95, chords: [[50, 'm'], [46, 'M'], [53, 'M'], [48, 'M']], drums: [['tom', 'x..x..x.x..x..xx', 0.8], ['snare', '............x.xx', 0.3]], bass: ['bass', 'r.r.r.r.r.r.r.r.', 0.35], chordsBy: ['strings', 'x...............', 0.5], arp: ['strings', '0.1.2.1.', 0.2, 12], tune: ['lead', [[null, 128], [74, 12], [77, 4], [76, 8], [72, 8], [74, 24], [null, 8]], 0.18], when: { drums: [0.25, 1], arp: [0.125, 1] } });
music('Cinematic', 'Silent Space', 'Slow pads in the dark.', { bpm: 60, bars: 8, wet: 0.55, size: 1, chords: [[48, 'M7'], [45, 'm7'], [53, 'M7'], [52, 'm7']], chordsBy: ['pad', 'x...............', 0.6], bass: ['sub', 'r...............', 0.4], arp: ['bell', '0.......2...1...', 0.12, 24] });
music('Cinematic', 'Emotional Piano', 'For goodbyes.', { bpm: 68, bars: 12, wet: 0.35, size: 0.9, chords: [[57, 'm'], [53, 'M'], [48, 'M'], [55, 'M']], bass: ['sub', 'r...............', 0.3], arp: ['piano', '0.1.2.1.3.2.1.2.', 0.32, 0], tune: ['piano', [[76, 12], [74, 4], [72, 12], [69, 4], [71, 16], [67, 8], [71, 8], [null, 64]], 0.45], chordsBy: ['strings', 'x...............', 0.16], when: { chords: [0.33, 1] } });
music('Cinematic', 'Dark Investigation', 'Clues and shadows.', { bpm: 84, wet: 0.35, chords: [[45, 'm'], [46, 'M'], [45, 'm'], [44, 'M']], drums: [['soft', 'x.........x.....', 0.8], ['rim', '....o.......o..o', 0.4], ['shaker', 'o.o.o.o.o.o.o.o.', 0.3]], bass: ['bass', 'r.......r.......', 0.4], arp: ['pluck', '0..1..2...1..0..', 0.28, 12], chordsBy: ['strings', 'x...............', 0.2] });
music('Cinematic', 'Horror House', 'Do not go in.', { bpm: 62, bars: 8, wet: 0.5, size: 1, chords: [[48, 'm'], [49, 'M'], [47, 'm'], [48, 'm']], chordsBy: ['strings', 'x...............', 0.3], bass: ['sub', 'r.......r.......', 0.5], tune: ['bell', [[84, 4], [83, 4], [79, 8], [80, 4], [78, 12]], 0.2] });
music('Bangla', 'Baul Path', 'Plucked strings and dhol.', { bpm: 100, wet: 0.15, hold: 2, chords: [[50, 'M'], [55, 'M'], [50, 'M'], [57, 'M']], drums: [['dhol', 'x..x..x.x..x....'], ['dholHi', '..x.xx.x..x.xxxx', 0.5]], bass: ['sub', 'r.......r.......', 0.35], arp: ['pluck', '0.0.2.0.0.2.1.0.', 0.3, 0], tune: ['flute', [[null, 64], [74, 6], [76, 2], [78, 4], [81, 4], [78, 8], [76, 4], [74, 4], [71, 8], [69, 4], [71, 4], [74, 16]], 0.32] });
music('Bangla', 'Boishakhi Dhol', 'A street parade.', { bpm: 126, wet: 0.12, hold: 2, chords: [[52, 'M'], [57, 'M'], [59, 'M'], [52, 'M']], drums: [['dhol', 'x.x..x.xx.x..x..'], ['dholHi', 'x.xxx.xxx.xxx.xx', 0.55], ['clap', back, 0.4]], bass: ['sub', 'r.....r.r.......', 0.35], tune: ['flute', [[76, 4], [78, 4], [80, 4], [83, 4], [80, 4], [78, 4], [76, 8], [73, 4], [76, 4], [78, 8], [76, 16]], 0.32] });
music('Bangla', 'Holud Rhythm', 'For the wedding night.', { bpm: 112, wet: 0.15, chords: [[57, 'm'], [55, 'M'], [53, 'M'], [55, 'M']], drums: [['dhol', 'x..x.x..x..x.x..'], ['dholHi', '..x...xx..x...xx', 0.5], ['shaker', 'xoxoxoxoxoxoxoxo', 0.3]], bass: ['bass', 'r..r....r..r....', 0.35], arp: ['pluck', '0.2.1.2.0.2.1.3.', 0.28, 12], tune: ['strings', [[null, 64], [81, 8], [79, 4], [77, 4], [76, 16], [74, 8], [76, 8], [72, 16]], 0.2] });
music('Game', 'Pixel Quest', 'An 8-bit adventure.', { bpm: 150, chords: [[60, 'M'], [57, 'm'], [53, 'M'], [55, 'M']], drums: [['kick', 'x...x...x...x...', 0.6], ['hat', '..x...x...x...x.', 0.6], ['snare', back, 0.4]], bass: ['bass', 'r.r.8.r.r.r.8.r.', 0.35], arp: ['square', '0121', 0.09, 12], tune: ['square', [[null, 64], [84, 4], [79, 2], [76, 2], [79, 8], [81, 4], [79, 4], [76, 8], [null, 32]], 0.22] });
music('Game', 'Boss Battle', 'Fast and angry.', { bpm: 164, chords: [[52, 'm'], [53, 'M'], [52, 'm'], [50, 'm']], drums: [['kick', 'x.x...x.x.x...x.', 0.9], ['snare', back, 0.6], ['hat', eighth, 0.4]], bass: ['bass', 'r.rr8.r.r.rr8.r.', 0.45], arp: ['square', '0120312003120213', 0.13, 12] });
music('Business', 'Clean Pitch', 'Positive, stays in the back.', { bpm: 110, wet: 0.18, chords: [[60, 'M'], [64, 'm'], [57, 'm'], [53, 'M']], drums: [['soft', four, 0.7], ['clap', back, 0.3], ['shaker', eighth, 0.35]], bass: ['sub', 'r.......r.......', 0.4], arp: ['pluck', '0.1.2.3.2.1.2.1.', 0.22, 12], chordsBy: ['pad', 'x...............', 0.35], when: { drums: [0.25, 1] } });
music('Business', 'Tech Launch', 'Modern and precise.', { bpm: 120, wet: 0.15, chords: [[57, 'm7'], [60, 'M'], [55, 'M'], [62, 's']], drums: [['kick', 'x.....x.x.......'], ['clap', back, 0.5], ['hat', 'xoxoxoxoxoxoxoxo', 0.3]], bass: ['bass', 'r.....r.r.......', 0.45], arp: ['epiano', '0.2.3.1.', 0.22, 12], chordsBy: ['pad', 'x...............', 0.3] });
music('Love', 'First Dance', 'A slow, soft waltz of keys.', { bpm: 74, bars: 12, wet: 0.35, chords: [[60, 'M'], [57, 'm7'], [53, 'M7'], [55, 'M']], bass: ['sub', 'r.......5.......', 0.3], chordsBy: ['strings', 'x...............', 0.18], arp: ['piano', '0.1.2.3.2.1.2.1.', 0.26, 0], tune: ['bell', [[null, 32], [79, 8], [76, 8], [74, 4], [76, 4], [72, 8]], 0.12] });

// ---------------------------------------------------------------- files
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const WORKERS = 4, part = process.env.PART && +process.env.PART, list = [];
if (part === undefined) {
  await Promise.all([...Array(WORKERS)].map((_, k) => new Promise((done, fail) => fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, PART: String(k) } })
    .on('message', ([i, item]) => (list[i] = item)).on('exit', (code) => (code ? fail(Error(`worker ${k} failed`)) : done())))));
  if (!only) writeFileSync(listFile, JSON.stringify(list));
} else for (const [i, s] of S.entries()) {
  if (i % WORKERS !== part) continue;
  const id = slug(s.name), ms = () => Math.round((b[0].length / SR) * 1000);
  if (only && !id.includes(only)) continue;
  seed = i * 7919 + 1;
  const b = cut(s.make(), s.loop), n = b[0].length, wav = Buffer.alloc(44 + n * 4);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40);
  let sum = 0; for (let k = 0; k < n; k++) for (let c = 0; c < 2; c++) { const v = b[c][k]; if (!Number.isFinite(v)) throw Error('bad sample in ' + id); sum += v * v; wav.writeInt16LE(Math.round(clamp(v, -1, 1) * 32767), 44 + k * 4 + c * 2); }
  const file = `${out}/${id}.wav`; writeFileSync(file, wav);
  await run(FF, ['-v', 'error', '-y', '-i', file, '-c:a', 'aac', '-b:a', s.loop ? '112k' : '96k', '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', `${out}/${id}.m4a`]);
  unlinkSync(file);
  // The peaks of the wave for the tile, 0..99, 48 of them.
  const wave = [...Array(48)].map((_, k) => { let p = 0; for (let x = Math.floor((k * n) / 48); x < Math.floor(((k + 1) * n) / 48); x += 3) p = Math.max(p, Math.abs(b[0][x]), Math.abs(b[1][x])); return p; });
  const top = Math.max(...wave, 1e-6);
  process.send([i, { category: s.loop ? `${s.category} music` : s.category, name: s.name, description: s.description, spec: { file: `${id}.m4a`, durationMs: ms(), music: Boolean(s.loop), wave: wave.map((p) => Math.round((p / top) * 99)) } }]);
  console.log(id, (n / SR).toFixed(2) + ' s', (20 * Math.log10(Math.sqrt(sum / n / 2))).toFixed(1) + ' dB');
}
