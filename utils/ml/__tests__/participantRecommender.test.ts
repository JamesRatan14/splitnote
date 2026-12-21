import { describe, expect, it } from 'vitest';
import { recommendParticipants } from '../participantRecommender';
import { item } from './helpers';

const TODAY = '2026-12-21'; // a Monday

describe('recommendParticipants', () => {
  it('returns [] for empty history', () => {
    expect(recommendParticipants('dinner', TODAY, [], [])).toEqual([]);
  });

  it('returns [] when topK is 0', () => {
    expect(recommendParticipants('dinner', TODAY, [], [item('dinner', 10, TODAY, ['A'])], 0)).toEqual([]);
  });

  it('returns [] when every past participant is already selected (case-insensitive)', () => {
    const h = [item('dinner', 10, TODAY, ['Alex', 'Sam'])];
    expect(recommendParticipants('dinner', TODAY, ['alex', 'SAM'], h)).toEqual([]);
  });

  it('works with an empty / stopword-only title (no similarity term)', () => {
    const h = [item('dinner', 10, TODAY, ['Alex'])];
    const [r] = recommendParticipants('', TODAY, [], h);
    // same day: decay 1, sim 0, coocc 0, same weekday 0.3 -> 0.2 + 0.3
    expect(r.name).toBe('Alex');
    expect(r.score).toBeCloseTo(0.5, 10);
    expect(recommendParticipants('the of', TODAY, [], h)[0].score).toBeCloseTo(0.5, 10);
  });

  it('computes the documented score: decay x (0.2 + sim + 1.5*coocc + 0.3*sameDow)', () => {
    // 45 days earlier (one half-life), different weekday, identical title, selected friend co-occurs.
    const h = [item('pizza night', 10, '2026-11-06', ['Sel', 'Bea'])]; // Friday
    const [r] = recommendParticipants('pizza night', TODAY, ['Sel'], h);
    expect(r.name).toBe('Bea');
    expect(r.score).toBeCloseTo(0.5 * (0.2 + 1 + 1.5), 6);
  });

  it('applies recency decay symmetrically (future-dated history decays too)', () => {
    const past = recommendParticipants('x', TODAY, [], [item('y', 1, '2026-11-06', ['A'])])[0].score;
    const future = recommendParticipants('x', TODAY, [], [item('y', 1, '2027-02-04', ['A'])])[0].score;
    expect(past).toBeCloseTo(0.5 * 0.2, 6);
    expect(future).toBeCloseTo(past, 6);
  });

  it('sums contributions across transactions and merges names case-insensitively, keeping the first spelling', () => {
    const h = [item('a', 1, TODAY, ['alex']), item('b', 1, TODAY, ['Alex']), item('c', 1, TODAY, ['Sam'])];
    const r = recommendParticipants('', TODAY, [], h);
    expect(r.map(x => x.name)).toEqual(['alex', 'Sam']);
    expect(r[0].score).toBeCloseTo(2 * r[1].score, 10);
  });

  it('keeps history order for exact score ties (stable sort)', () => {
    const h = [item('a', 1, TODAY, ['Zed', 'Amy', 'Bo'])];
    const r = recommendParticipants('', TODAY, [], h);
    expect(r.map(x => x.name)).toEqual(['Zed', 'Amy', 'Bo']);
    expect(new Set(r.map(x => x.score)).size).toBe(1);
  });

  it('truncates to topK at the boundary', () => {
    const h = [item('a', 1, TODAY, ['A', 'B', 'C', 'D', 'E', 'F'])];
    expect(recommendParticipants('', TODAY, [], h)).toHaveLength(5); // default topK
    expect(recommendParticipants('', TODAY, [], h, 6)).toHaveLength(6);
    expect(recommendParticipants('', TODAY, [], h, 100)).toHaveLength(6);
  });

  it('co-occurrence with the selected friend outranks raw frequency', () => {
    const h = [
      item('lunch', 10, '2026-12-15', ['Freq']), // Tuesday, different weekday
      item('lunch', 10, '2026-12-15', ['Freq']),
      item('lunch', 10, '2026-12-15', ['Sel', 'Buddy']),
    ];
    const r = recommendParticipants('dinner', TODAY, ['Sel'], h);
    expect(r[0].name).toBe('Buddy');
  });

  it('title similarity breaks what would otherwise be a tie', () => {
    const h = [item('gas station', 30, '2026-12-14', ['Driver']), item('movie', 30, '2026-12-14', ['Film'])];
    const r = recommendParticipants('gas', TODAY, [], h);
    expect(r[0].name).toBe('Driver');
    expect(r[0].score).toBeGreaterThan(r[1].score);
  });

  it('counts a weekday match exactly at the 7-day boundary', () => {
    const same = recommendParticipants('', TODAY, [], [item('a', 1, '2026-12-14', ['A'])])[0].score; // Monday
    const diff = recommendParticipants('', TODAY, [], [item('a', 1, '2026-12-13', ['A'])])[0].score; // Sunday
    expect(same).toBeGreaterThan(diff);
  });

  it('a history item with no participants contributes nothing', () => {
    expect(recommendParticipants('dinner', TODAY, [], [item('dinner', 10, TODAY, [])])).toEqual([]);
  });
});
