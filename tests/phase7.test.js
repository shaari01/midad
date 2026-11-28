import { describe, it, expect } from 'vitest';
import { roughenD, chordFn, envelopeD, distortPoints } from '../src/core/shapetools.js';
import { toItem } from '../src/core/geometry.js';
import { sampleContours } from '../src/core/warp.js';

const circle = (r = 100, cx = 200, cy = 200) => `M${cx - r},${cy} A${r},${r} 0 1 0 ${cx + r},${cy} A${r},${r} 0 1 0 ${cx - r},${cy} Z`;

describe('roughen', () => {
  it('turns a circle into a few straight lines and keeps its size', () => {
    const d = roughenD(circle(), 60);
    expect(/[CQASc]/.test(d)).toBe(false);
    const n = (d.match(/L/g) || []).length;
    expect(n).toBeGreaterThan(3);
    expect(n).toBeLessThan(40);
    const b = toItem(d).bounds;
    expect(b.width).toBeGreaterThan(170);
    expect(b.width).toBeLessThan(205);
  });
  it('0 % changes nothing', () => { expect(roughenD('M0,0 L10,0 L10,10 Z', 0)).toBe('M0,0 L10,0 L10,10 Z'); });
});

describe('shape chords and envelope', () => {
  it('measures the width of a triangle at a height', () => {
    const { chord } = chordFn('M0,100 L100,100 L50,0 Z');
    const [x0, x1] = chord(50);
    expect(x0).toBeCloseTo(25, 0);
    expect(x1).toBeCloseTo(75, 0);
  });
  it('bends a rectangle into a triangle', () => {
    const d = envelopeD('M0,0 L200,0 L200,50 L0,50 Z', 'M300,400 L500,400 L400,200 Z');
    const b = toItem(d).bounds;
    expect(b.x).toBeCloseTo(300, -1);
    expect(b.y).toBeCloseTo(200, -1);
    expect(b.width).toBeCloseTo(200, -1);
    expect(b.height).toBeCloseTo(200, -1);
  });
});

describe('distort brush', () => {
  const ring = () => sampleContours(circle(100, 0, 0), 4);
  const radius = (c) => Math.max(...c[0].pts.map(([x, y]) => Math.hypot(x, y)));
  it('bloat pushes points out, pinch pulls them in', () => {
    const a = ring(); for (let i = 0; i < 10; i++) distortPoints(a, [100, 0], 60, 'bloat', 1);
    expect(radius(a)).toBeGreaterThan(101);
    const b = ring(); const before = b[0].pts.find(([x]) => x > 99)[0];
    for (let i = 0; i < 10; i++) distortPoints(b, [60, 0], 80, 'pinch', 1);
    expect(Math.max(...b[0].pts.map(([x]) => x))).toBeLessThan(before);
  });
  it('points outside the brush do not move', () => {
    const a = ring(); const far = a[0].pts.find(([x]) => x < -99).slice();
    distortPoints(a, [100, 0], 50, 'twirl', 1);
    expect(a[0].pts.find(([x, y]) => Math.abs(x - far[0]) < 1e-9 && Math.abs(y - far[1]) < 1e-9)).toBeTruthy();
  });
});
