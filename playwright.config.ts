import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e', timeout: 60_000, expect: { timeout: 8000 }, workers: 3, fullyParallel: true, retries: 0, outputDir: 'test-results',
  reporter: [['list'], ['json', { outputFile: '.artifacts/e2e.json' }]], use: { trace: 'retain-on-failure', actionTimeout: 8000 },
});
