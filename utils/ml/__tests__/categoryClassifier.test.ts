import { describe, expect, it } from 'vitest';
import { CategoryClassifier, predictPaymentMode } from '../categoryClassifier';
import { NaiveBayes } from '../naiveBayes';
import { jaccard, tokenize } from '../tokenize';
import { CATEGORIES } from '../types';
import { item } from './helpers';

describe('tokenize / jaccard', () => {
  it('returns no tokens for empty, punctuation-only, digit-only or stopword-only text', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('  !!! 42 $ ')).toEqual([]);
    expect(tokenize('the and of a')).toEqual([]);
  });

  it('lowercases, strips possessives/quotes and drops 1-char tokens', () => {
    expect(tokenize("Joe's 'Pizza' x 2")).toEqual(['joe', 'pizza']);
  });

  it('jaccard is 0 for two empty sets, 1 for identical sets, partial otherwise', () => {
    expect(jaccard([], [])).toBe(0);
    expect(jaccard(['a'], [])).toBe(0);
    expect(jaccard(['x', 'y'], ['y', 'x', 'x'])).toBe(1);
    expect(jaccard(['x', 'y'], ['y', 'z'])).toBeCloseTo(1 / 3);
  });
});

describe('NaiveBayes', () => {
  it('returns null when untrained', () => {
    expect(new NaiveBayes().predict(['anything'])).toBeNull();
  });

  it('falls back to the class prior when no token is known (or tokens are empty)', () => {
    const nb = new NaiveBayes();
    nb.train(['coffee'], 'A');
    nb.train(['coffee'], 'A');
    nb.train(['taxi'], 'B');
    for (const toks of [[], ['unseen']]) {
      const p = nb.predict(toks);
      expect(p?.label).toBe('A');
      expect(p?.probability).toBeCloseTo(2 / 3);
    }
  });

  it('breaks exact ties in favour of the first-trained label', () => {
    const nb = new NaiveBayes();
    nb.train(['x'], 'first');
    nb.train(['x'], 'second');
    const p = nb.predict(['x']);
    expect(p?.label).toBe('first');
    expect(p?.scores.first).toBeCloseTo(0.5);
    expect(p?.scores.second).toBeCloseTo(0.5);
  });

  it('produces posteriors that sum to 1', () => {
    const nb = new NaiveBayes();
    nb.train(['a', 'b'], 'L1');
    nb.train(['c'], 'L2');
    nb.train(['a'], 'L3');
    const p = nb.predict(['a', 'c']);
    const sum = Object.values(p?.scores ?? {}).reduce((s, v) => s + v, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('round-trips through toJSON', () => {
    const nb = new NaiveBayes();
    nb.train(['uber'], 'Transport');
    const copy = new NaiveBayes(JSON.parse(JSON.stringify(nb.toJSON())));
    expect(copy.predict(['uber'])).toEqual(nb.predict(['uber']));
  });
});

describe('CategoryClassifier.predict', () => {
  const clf = new CategoryClassifier();

  it.each(['', '   ', '123 !!', 'the of and', 'zzqx blorp'])(
    'returns Other with confidence 0 for input with no known token: %j',
    title => {
      expect(clf.predict(title)).toEqual({ category: 'Other', confidence: 0 });
    }
  );

  it.each([
    ['Uber ride home', 'Transport'],
    ['Movie tickets', 'Entertainment'],
    ['Hotel booking', 'Travel'],
    ['Weekly groceries', 'Groceries'],
    ['Electricity bill', 'Utilities'],
  ] as const)('classifies seed-like title %j as %s', (title, cat) => {
    expect(clf.predict(title).category).toBe(cat);
  });

  it('only returns known categories with confidence in (0, 1]', () => {
    const p = clf.predict('dinner tickets uber');
    expect(CATEGORIES).toContain(p.category);
    expect(p.confidence).toBeGreaterThan(0);
    expect(p.confidence).toBeLessThanOrEqual(1);
  });

  it('ignores unknown tokens mixed with known ones', () => {
    expect(clf.predict('uber blorpxx').category).toBe(clf.predict('uber').category);
  });

  it('learn() personalises a new word and weight=0 is a no-op', () => {
    const c = new CategoryClassifier();
    expect(c.predict('padel').confidence).toBe(0);
    c.learn('padel', 'Entertainment', 0);
    expect(c.predict('padel').confidence).toBe(0);
    c.learn('padel', 'Entertainment');
    expect(c.predict('padel').category).toBe('Entertainment');
  });

  it('learn() with the default weight overrides a seed category', () => {
    const c = new CategoryClassifier();
    expect(c.predict('laundry').category).toBe('Utilities');
    c.learn('laundry', 'Other');
    expect(c.predict('laundry').category).toBe('Other');
  });

  it('instances do not share learned state', () => {
    const a = new CategoryClassifier();
    a.learn('padel', 'Entertainment');
    expect(new CategoryClassifier().predict('padel').confidence).toBe(0);
  });
});

describe('predictPaymentMode', () => {
  const tenCash = Array.from({ length: 10 }, (_, i) => item(`coffee ${i}`, 5, '2026-01-01', ['A'], 'Cash'));

  it('returns null for empty history', () => {
    expect(predictPaymentMode('coffee', [])).toBeNull();
  });

  it('returns null one below the minHistory boundary and predicts at it', () => {
    expect(predictPaymentMode('coffee', tenCash.slice(0, 9))).toBeNull();
    expect(predictPaymentMode('coffee', tenCash)).toEqual({ mode: 'Cash', confidence: 1 });
  });

  it('respects a custom minHistory, including 0 with empty history', () => {
    expect(predictPaymentMode('coffee', tenCash.slice(0, 2), 2)?.mode).toBe('Cash');
    expect(predictPaymentMode('coffee', [], 0)).toBeNull(); // untrained model -> null
  });

  it('uses title evidence over the majority prior', () => {
    const hist = [
      ...Array.from({ length: 7 }, () => item('groceries', 40, '2026-01-01', ['A'], 'Debit Card')),
      ...Array.from({ length: 3 }, () => item('uber ride', 20, '2026-01-01', ['A'], 'Apple Pay')),
    ];
    expect(predictPaymentMode('uber', hist)?.mode).toBe('Apple Pay');
    // Unknown title -> falls back to the prior (majority mode).
    const p = predictPaymentMode('', hist);
    expect(p?.mode).toBe('Debit Card');
    expect(p?.confidence).toBeCloseTo(0.7);
  });

  it('breaks a 50/50 tie toward the mode seen first in history', () => {
    const hist = [
      ...Array.from({ length: 5 }, () => item('lunch', 10, '2026-01-01', ['A'], 'Zelle')),
      ...Array.from({ length: 5 }, () => item('lunch', 10, '2026-01-01', ['A'], 'Cash')),
    ];
    const p = predictPaymentMode('lunch', hist);
    expect(p?.mode).toBe('Zelle');
    expect(p?.confidence).toBeCloseTo(0.5);
  });
});
