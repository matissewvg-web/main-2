import { defineConfig } from 'vite';

export default defineConfig({
  test: { environment: 'node', include: ['tools/**/*.test.ts'], testTimeout: 1_800_000 },
} as any);
