import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { DATABASE_URL, PORTA_API, PORTA_WEB, URL_API, URL_WEB } from './support/ambiente';

const raiz = join(import.meta.dirname, '..');
const emCI = !!process.env.CI;

// iPhone no Chromium (o único navegador instalado): perfil do dispositivo sem o navegador padrão do WebKit.
const { defaultBrowserType: _ignorado, ...iphone } = devices['iPhone 13'];

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: emCI,
  retries: emCI ? 1 : 0,
  workers: emCI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  // Em CI: lista no log, anotações do GitHub, relatório HTML e JSON (o JSON alimenta o aviso de testes instáveis).
  reporter: emCI
    ? [['list'], ['github'], ['html', { open: 'never' }], ['json', { outputFile: 'resultado.json' }]]
    : [['list']],
  globalSetup: './support/preparar-suite.ts',
  use: {
    baseURL: URL_WEB,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'mobile', use: { ...iphone }, testMatch: /mobile\.spec\.ts/ },
  ],
  // API e web REAIS: banco de teste próprio, API do código-fonte e o front compilado (next build + next start), nunca o next dev.
  webServer: [
    {
      // O seed recria o banco ANTES de a API subir (a verificação de saúde consulta o banco).
      command: 'npx tsx ../e2e/seed/seed.ts && npx tsx src/server.ts',
      cwd: join(raiz, 'api'),
      url: `${URL_API}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'test',
        PORT: String(PORTA_API),
        DATABASE_URL,
        JWT_SECRET: 'e2e-secret-somente-para-testes',
        JWT_EXPIRES_IN: '1h',
        CORS_ORIGIN: URL_WEB,
        APP_URL: URL_WEB,
        UPLOADS_DIR: join(import.meta.dirname, '.uploads'),
      },
    },
    {
      command: `npx next start --hostname 127.0.0.1 --port ${PORTA_WEB}`,
      cwd: join(raiz, 'web'),
      url: `${URL_WEB}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'production',
        API_URL: URL_API,
        ORIGENS_PERMITIDAS: URL_WEB,
        NEXT_PUBLIC_MODO_DEMO: 'false',
      },
    },
  ],
});
