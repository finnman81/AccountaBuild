/**
 * Makes the sound of the January lock (assets/sounds/lock.wav): 28 metal ticks
 * over 1.3 s, one per mark on the dial, then the padlock closing on a bell. The
 * bell carries it: phone speakers can't play the low thud.
 * One file on purpose, see src/services/lockSounds.ts.
 * The tick times match HOLD_MS and the mark count in src/components/newyear/LockDial.tsx.
 *   node scripts/make-lock-sounds.js
 */
const fs = require('fs');
const path = require('path');

const RATE = 44100;
const MARKS = 28;
const HOLD = 1.3;

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const buffer = (sec) => new Float64Array(Math.round(sec * RATE));

/** Decaying tone, sliding from f0 to f1. */
function tone(out, at, ms, f0, f1, vol) {
  const n = Math.round((ms / 1000) * RATE);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    phase += (2 * Math.PI * f0 * (f1 / f0) ** x) / RATE;
    const k = Math.round(at * RATE) + i;
    if (k < out.length) out[k] += Math.sin(phase) * vol * Math.exp(-5 * x);
  }
}

/** Short burst of noise through a band-pass at `hz`: the click of metal. */
function click(out, at, ms, hz, q, vol) {
  const n = Math.round((ms / 1000) * RATE);
  const w = (2 * Math.PI * hz) / RATE;
  const a = Math.sin(w) / (2 * q);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const x = rnd() * (1 - i / n) ** 3;
    const y = (a * x - a * x2 + 2 * Math.cos(w) * y1 - (1 - a) * y2) / (1 + a);
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    const k = Math.round(at * RATE) + i;
    if (k < out.length) out[k] += y * vol;
  }
}

/** Scale so the loudest point sits at `peak`. */
function level(out, peak) {
  const max = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return out.map((v) => (v / max) * peak);
}

function save(name, out) {
  const data = Buffer.alloc(out.length * 2);
  out.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  const file = path.join(__dirname, '..', 'assets', 'sounds', name);
  fs.writeFileSync(file, Buffer.concat([head, data]));
  console.log(name, `${(out.length / RATE).toFixed(2)} s, ${Math.round((data.length + 44) / 1024)} KB`);
}

const wind = buffer(HOLD + 0.05);
for (let k = 1; k <= MARKS; k++) {
  const at = (k / MARKS) * HOLD;
  click(wind, at, 18, 2600 + k * 50, 1.2, 1);
  tone(wind, at, 22, 1500 + k * 28, 1500 + k * 28, 0.12);
}

const shut = buffer(1.7);
click(shut, 0, 60, 1500, 1.2, 1.6);
tone(shut, 0, 260, 170, 58, 0.9);
click(shut, 0.085, 45, 2400, 1.2, 1.2);
tone(shut, 0.085, 150, 320, 150, 0.3);
// [times the note, ms, level]: the uneven upper partials are what make it a bell.
for (const [ratio, ms, vol] of [[1, 1550, 0.62], [2.003, 1000, 0.3], [2.76, 620, 0.2], [5.4, 260, 0.1]]) {
  tone(shut, 0.11, ms, 1174.7 * ratio, 1174.7 * ratio, vol);
}

const out = buffer(HOLD + 1.7);
level(wind, 0.45).forEach((v, i) => { out[i] += v; });
const start = Math.round(HOLD * RATE);
level(shut, 0.6).forEach((v, i) => { if (start + i < out.length) out[start + i] += v; });
save('lock.wav', out);
