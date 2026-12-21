/** Portas e banco exclusivos do E2E: nunca colidem com o ambiente de desenvolvimento (3000/3001) nem com os testes de API. */
export const PORTA_API = 3201;
export const PORTA_WEB = 3200;
export const URL_API = `http://localhost:${PORTA_API}`;
export const URL_WEB = `http://localhost:${PORTA_WEB}`;

export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://flowdesk:flowdesk@localhost:5432/flowdesk_e2e?schema=public';

export const SENHA = 'E2e@Senha123';
export const LIMITE_DISPENSA = 5000;

/** Pessoas do seed do E2E. O e-mail é a identidade; o perfil e o departamento vêm do seed. */
export const PESSOAS = {
  alice: { nome: 'Alice Souza', email: 'alice@e2e.local', perfil: 'SOLICITANTE', departamento: 'Tecnologia' },
  bob: { nome: 'Bob Lima', email: 'bob@e2e.local', perfil: 'GESTOR', departamento: 'Tecnologia' },
  carol: { nome: 'Carol Dias', email: 'carol@e2e.local', perfil: 'COMPRAS', departamento: null },
  dan: { nome: 'Dan Rocha', email: 'dan@e2e.local', perfil: 'FINANCEIRO', departamento: null },
  admin: { nome: 'Ana Admin', email: 'admin@e2e.local', perfil: 'ADMIN', departamento: null },
  // Outro departamento: para o teste de segurança (Alice não pode ver o que é de Marketing).
  eva: { nome: 'Eva Prado', email: 'eva@e2e.local', perfil: 'SOLICITANTE', departamento: 'Marketing' },
  // Departamento isolado do painel: só o teste do painel cria dados ali, então os totais não variam com os outros testes em paralelo.
  pedro: { nome: 'Pedro Alves', email: 'pedro@e2e.local', perfil: 'SOLICITANTE', departamento: 'Painel' },
  paula: { nome: 'Paula Reis', email: 'paula@e2e.local', perfil: 'GESTOR', departamento: 'Painel' },
} as const;

export type Pessoa = keyof typeof PESSOAS;
