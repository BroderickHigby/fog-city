import { describe, expect, it } from 'vitest';
import { everyFrame, glide } from '../../src/audio/glide.ts';

/** An AudioParam that only writes down what it is told. */
function param() {
  const calls: number[][] = [];
  return { calls, setTargetAtTime(...at: number[]) { calls.push(at); } } as unknown as AudioParam & { calls: number[][] };
}

describe('glide', () => {
  it('sends the first target and every change that can be heard', () => {
    const p = param();
    glide(p, 1, 0, .05); glide(p, 1.01, .1, .05); glide(p, .5, .2, .05);
    expect(p.calls.map(([to]) => to)).toEqual([1, 1.01, .5]);
  });

  it('is silent while the target stays: a browser keeps every change until its time has passed', () => {
    const p = param();
    for (let i = 0; i < 600; i++) glide(p, 1 + i * 1e-7, i / 60, .05);
    expect(p.calls).toHaveLength(1);
  });

  it('does not lose a slow change: it measures from the last target that was sent', () => {
    const p = param();
    for (let i = 0; i <= 600; i++) glide(p, 1 + i * 1e-4, i / 60, .05);
    expect(p.calls.length).toBeGreaterThan(20);
    expect(Math.abs(p.calls.at(-1)![0]! - 1.06)).toBeLessThan(.0021);
  });

  it('goes all the way to zero, and keeps each parameter apart', () => {
    const a = param(), b = param();
    glide(a, .4, 0, .05); glide(b, .4, 0, .05); glide(a, 0, 1, .05); glide(a, 0, 2, .05);
    expect(a.calls.map(([to]) => to)).toEqual([.4, 0]);
    expect(b.calls).toHaveLength(1);
  });

  it('stays out of the full city\'s cars: everyFrame sends all it is given', () => {
    const p = param();
    for (let i = 0; i < 60; i++) everyFrame(p, 1, i / 60, .05);
    expect(p.calls).toEqual(Array.from({ length: 60 }, (_, i) => [1, i / 60, .05]));
  });
});
