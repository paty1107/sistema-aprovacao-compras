import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { request } from '@playwright/test';
import { PESSOAS, SENHA, URL_WEB, type Pessoa } from './ambiente';

export const PASTA_SESSOES = join(import.meta.dirname, '../.auth');

/**
 * Roda UMA vez antes da suíte (os servidores já estão de pé; o banco foi recriado pelo seed antes de a API subir):
 * guarda a sessão de cada pessoa.
 * Os testes que não são sobre login reutilizam a sessão; o login pela tela tem o seu próprio teste.
 */
export default async function globalSetup() {
  mkdirSync(PASTA_SESSOES, { recursive: true });
  const api = await request.newContext({ baseURL: URL_WEB });
  for (const pessoa of Object.keys(PESSOAS) as Pessoa[]) {
    const login = await api.post('/api/auth/login', { data: { email: PESSOAS[pessoa].email, senha: SENHA } });
    if (!login.ok()) throw new Error(`Login de ${pessoa} falhou no setup: ${login.status()} ${await login.text()}`);
    await api.storageState({ path: join(PASTA_SESSOES, `${pessoa}.json`) });
    await api.post('/api/auth/logout').catch(() => undefined);
  }
  await api.dispose();
}
