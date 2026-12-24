import { defineConfig } from 'vitest/config';

// Tests run in Node; they exercise the Worker's business logic without Cloudflare or Excel.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
