import { describe, expect, it } from 'vitest';
import { detectAnomalies, robustZ } from '../anomaly';
import { CategoryClassifier } from '../categoryClassifier';
import { item } from './helpers';

const clf = new CategoryClassifier();

describe('robustZ (median / MAD)', () => {
  it('uses median and MAD*1.4826 for an odd-length sample', () => {
    // median 3, |x-3| = [2,1,0,1,2] -> MAD 1
    expect(robustZ(6, [1, 2, 3, 4, 5])).toBeCloseTo(3 / 1.4826, 10);
  });

  it('averages the middle pair for an even-length sample', () => {
    // median 2.5, deviations [1.5,0.5,0.5,1.5] -> MAD 1
    expect(robustZ(2.5, [1, 2, 3, 4])).toBe(0);
    expect(robustZ(4, [4, 1, 3, 2])).toBeCloseTo(1.5 / 1.4826, 10); // order-independent
  });

  it('is resistant to a single extreme value in the sample', () => {
    expect(robustZ(6, [1, 2, 3, 4, 1000])).toBeCloseTo(robustZ(6, [1, 2, 3, 4, 5]), 10);
  });

  it('falls back to 25% of the median when MAD is 0', () => {
    expect(robustZ(30, [20, 20, 20, 20, 20])).toBeCloseTo(10 / (1.4826 * 5), 10);
  });

  it('falls back to a scale of 1 when MAD is 0 and the median is small', () => {
    expect(robustZ(3, [2, 2, 2])).toBeCloseTo(1 / 1.4826, 10); // 0.25*2 = 0.5 < 1
    expect(robustZ(1, [0, 0, 0])).toBeCloseTo(1 / 1.4826, 10);
  });

  it('is negative below the median and 0 at it; single-element sample works', () => {
    expect(robustZ(1, [1, 2, 3, 4, 5])).toBeLessThan(0);
    expect(robustZ(3, [1, 2, 3, 4, 5])).toBe(0);
    expect(robustZ(10, [10])).toBe(0);
  });

  it('returns NaN for an empty sample (callers must guard with minSample)', () => {
    expect(robustZ(5, [])).toBeNaN();
  });
});

describe('detectAnomalies — outliers', () => {
  const dinners = [20, 22, 25, 18, 24].map((a, i) => item(`dinner ${'abcde'[i]}`, a, `2026-11-0${i + 1}`));

  it('returns no flags for empty history', () => {
    expect(detectAnomalies({ title: 'dinner', amount: 9999, date: '2026-12-01' }, [], clf)).toEqual([]);
  });

  it('does not flag with fewer than minSample items (4 < 5), flags at exactly 5', () => {
    const c = { title: 'dinner', amount: 500, date: '2026-12-21' };
    expect(detectAnomalies(c, dinners.slice(0, 4), clf)).toEqual([]);
    const flags = detectAnomalies(c, dinners, clf);
    expect(flags).toHaveLength(1);
    expect(flags[0].kind).toBe('outlier');
    expect(flags[0].message).toBe('Unusually high for Food & Drink (median $22.00)');
  });

  it('never flags low amounts (one-sided test)', () => {
    expect(detectAnomalies({ title: 'dinner', amount: 0.01, date: '2026-12-21' }, dinners, clf)).toEqual([]);
  });

  it('uses a strict > threshold: z exactly at the threshold is not flagged', () => {
    // median 22, MAD 2 -> scale 2.9652; pick the amount so z == 3.5 exactly-ish
    const amount = 22 + 3.5 * 1.4826 * 2;
    const c = { title: 'dinner', amount, date: '2026-12-21' };
    const z = robustZ(amount, dinners.map(d => d.amount));
    expect(detectAnomalies(c, dinners, clf, { zThreshold: z })).toEqual([]);
    expect(detectAnomalies(c, dinners, clf, { zThreshold: z - 1e-9 })).toHaveLength(1);
  });

  it('falls back to all history when the category sample is too small, and says so', () => {
    const mixed = [
      item('uber', 10, '2026-11-01'),
      item('lyft', 12, '2026-11-02'),
      item('movie tickets', 11, '2026-11-03'),
      item('hotel booking', 9, '2026-11-04'),
      item('groceries', 13, '2026-11-05'),
    ];
    const flags = detectAnomalies({ title: 'dinner', amount: 400, date: '2026-12-21' }, mixed, clf);
    expect(flags).toHaveLength(1);
    expect(flags[0].message).toBe('Unusually high for your expenses (median $11.00)');
  });

  it('uses the zero-MAD fallback on identical history amounts', () => {
    const same = [1, 2, 3, 4, 5].map(i => item(`dinner ${i}`, 20, `2026-11-0${i}`));
    // scale = 1.4826 * 5; z(30) ≈ 1.35 -> no flag; z(60) ≈ 5.4 -> flag
    expect(detectAnomalies({ title: 'dinner', amount: 30, date: '2026-12-21' }, same, clf)).toEqual([]);
    expect(detectAnomalies({ title: 'dinner', amount: 60, date: '2026-12-21' }, same, clf)).toHaveLength(1);
  });

  it('minSample 0 with empty history does not throw or flag (NaN z)', () => {
    expect(detectAnomalies({ title: 'x', amount: 5, date: '2026-12-21' }, [], clf, { minSample: 0 })).toEqual([]);
  });
});

describe('detectAnomalies — duplicates', () => {
  const base = item('Dinner at Olive Garden', 42.5, '2026-12-10');

  const dup = (title: string, amount: number, date: string) =>
    detectAnomalies({ title, amount, date }, [base], clf).filter(f => f.kind === 'duplicate');

  it('flags same amount, similar title, same day', () => {
    const f = dup('dinner olive garden', 42.5, '2026-12-10');
    expect(f).toHaveLength(1);
    expect(f[0].message).toBe('Looks like a duplicate of "Dinner at Olive Garden" on Dec 10, 2026');
  });

  it('day-gap boundary: 2 days is a duplicate, 3 days is not (both directions)', () => {
    expect(dup('dinner olive garden', 42.5, '2026-12-12')).toHaveLength(1);
    expect(dup('dinner olive garden', 42.5, '2026-12-08')).toHaveLength(1);
    expect(dup('dinner olive garden', 42.5, '2026-12-13')).toHaveLength(0);
  });

  it('amount boundary: < half a cent matches, a full cent does not', () => {
    expect(dup('dinner olive garden', 42.504, '2026-12-10')).toHaveLength(1);
    expect(dup('dinner olive garden', 42.51, '2026-12-10')).toHaveLength(0);
  });

  it('title boundary: Jaccard exactly 0.5 matches, below 0.5 does not', () => {
    // base tokens {dinner, olive, garden}; {dinner, olive} -> 2/3; {dinner, pizza} -> 1/4
    expect(dup('dinner olive', 42.5, '2026-12-10')).toHaveLength(1);
    const two = item('pizza pasta', 42.5, '2026-12-10');
    const f = detectAnomalies({ title: 'pizza salad', amount: 42.5, date: '2026-12-10' }, [two], clf);
    expect(f.filter(x => x.kind === 'duplicate')).toHaveLength(0); // 1/3
    const half = detectAnomalies({ title: 'pizza', amount: 42.5, date: '2026-12-10' }, [two], clf); // 1/2
    expect(half.filter(x => x.kind === 'duplicate')).toHaveLength(1);
  });

  it('empty titles on both sides are never duplicates (Jaccard of empty sets is 0)', () => {
    const f = detectAnomalies({ title: '', amount: 5, date: '2026-12-10' }, [item('', 5, '2026-12-10')], clf);
    expect(f).toEqual([]);
  });

  it('reports only the first duplicate', () => {
    const hist = [item('coffee', 5, '2026-12-10'), item('coffee', 5, '2026-12-11')];
    const f = detectAnomalies({ title: 'coffee', amount: 5, date: '2026-12-10' }, hist, clf);
    expect(f).toHaveLength(1);
    expect(f[0].message).toContain('Dec 10, 2026');
  });

  it('can return an outlier and a duplicate together, outlier first', () => {
    const hist = [...[20, 22, 25, 18, 24].map((a, i) => item('dinner', a, `2026-11-0${i + 1}`)), item('dinner', 500, '2026-12-20')];
    const f = detectAnomalies({ title: 'dinner', amount: 500, date: '2026-12-21' }, hist, clf);
    expect(f.map(x => x.kind)).toEqual(['outlier', 'duplicate']);
  });

  // Regression: local midnights are 49 h apart here (DST fall-back); the gap must still count as 2 days.
  it('2-day gap across the DST fall-back change is still a duplicate', () => {
    const h = [item('dinner olive garden', 42.5, '2026-10-31')];
    const f = detectAnomalies({ title: 'dinner olive garden', amount: 42.5, date: '2026-11-02' }, h, clf);
    expect(f.filter(x => x.kind === 'duplicate')).toHaveLength(1);
  });
});
