import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { root: 'bench', include: ['*.run.ts'], testTimeout: 300_000, disableConsoleIntercept: true } });
