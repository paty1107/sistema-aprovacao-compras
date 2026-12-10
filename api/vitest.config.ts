import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './tests/setup/test-db-url.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/setup/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_SECRET: 'test-secret-para-vitest-minimo-16-chars',
      JWT_EXPIRES_IN: '1h',
    },
  },
});
