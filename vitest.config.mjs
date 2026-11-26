import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(process.cwd(), './src'),
      keytar: path.resolve(process.cwd(), './src/mocks/empty.ts'),
      'better-sqlite3': path.resolve(process.cwd(), './src/mocks/empty.ts'),
      electron: path.resolve(process.cwd(), './src/mocks/electron.ts'),
    },
  },
  test: {
    maxWorkers: 4,
    globals: true,
    environment: 'happy-dom',
    include: ['src/tests/unit/**/*.test.ts'],
    setupFiles: ['./src/tests/support/no-app-launch.setup.ts'],
  },
});
