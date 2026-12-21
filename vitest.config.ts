import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['utils/**/*.test.ts'],
    environment: 'node',
    // Date math uses local midnight ('T00:00:00'); pin a US zone with DST so results are reproducible.
    env: { TZ: 'America/New_York' },
    coverage: {
      provider: 'v8',
      include: [
        'utils/ml/categoryClassifier.ts',
        'utils/ml/participantRecommender.ts',
        'utils/ml/anomaly.ts',
        'utils/ml/naiveBayes.ts',
        'utils/ml/tokenize.ts',
      ],
      reporter: ['text', 'json-summary'],
      reportsDirectory: '.coverage',
      // Regression gate, not a quality claim: CI fails if a change leaves new branches untested.
      thresholds: { branches: 95, statements: 95, functions: 100, lines: 95 },
    },
  },
});
