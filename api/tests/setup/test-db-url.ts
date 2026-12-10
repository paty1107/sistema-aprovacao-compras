/** Banco usado pelos testes de integração (nunca o de desenvolvimento). */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://flowdesk:flowdesk@localhost:5432/flowdesk_test?schema=public';
