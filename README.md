# FlowDesk

Sistema de solicitações de compra com fluxo de aprovação por etapas.

> Projeto em construção — README completo (diagrama do fluxo, prints, como
> rodar, decisões técnicas) vem na etapa final de implementação.

## Stack

- **api**: Node.js, TypeScript, Express, Prisma, PostgreSQL, Zod, Nodemailer, node-cron
- **web**: Next.js (App Router), TypeScript, React, Tailwind CSS
- Testes: Vitest + Supertest (api), Vitest + Testing Library (web), Playwright (e2e)
- Docker: Postgres + Mailpit em desenvolvimento; api/web containerizados antes do deploy

## Rodando em desenvolvimento

Pré-requisitos: Node.js 22+ e Docker.

```bash
npm install                     # instala api e web (gera o Prisma Client)
docker compose up -d            # Postgres (5432) + Mailpit (SMTP 1025, UI http://localhost:8025)
cp api/.env.example api/.env
npm run db:migrate -w api       # aplica as migrations no banco de desenvolvimento
npm run db:seed -w api          # cria dados de exemplo (ver tabela abaixo)
npm run dev -w api              # API em http://localhost:3001
```

Health-check: `GET http://localhost:3001/api/health` → `200` com o banco ok, `503` se o banco cair.

### Usuários de exemplo (seed)

> **Senha de todos:** `Seed@123` — apenas para desenvolvimento local.

| E-mail                   | Perfil       | Departamento |
|--------------------------|--------------|--------------|
| alice@flowdesk.local     | SOLICITANTE  | TI           |
| bob@flowdesk.local       | GESTOR       | TI (gestor)  |
| carol@flowdesk.local     | COMPRAS      | Compras      |
| dan@flowdesk.local       | FINANCEIRO   | Financeiro   |
| admin@flowdesk.local     | ADMIN        | —            |

Login: `POST /api/auth/login` com `{ "email": "...", "senha": "Seed@123" }`

### Testes da API

```bash
npm test -w api
```

Os testes de integração usam um banco separado, `flowdesk_test` (no mesmo Postgres do
docker-compose), criado e migrado automaticamente antes da suíte. Para apontar para outro
banco, defina `TEST_DATABASE_URL`.

## Estrutura da API

```
api/
├── prisma/            schema.prisma + migrations
└── src/
    ├── config/        validação das variáveis de ambiente (Zod)
    ├── routes/        definição das rotas HTTP
    ├── controllers/   traduzem HTTP ⇄ chamadas de service
    ├── services/      regras de negócio
    ├── repositories/  acesso ao banco (Prisma)
    ├── middlewares/   tratamento de erros, 404 etc.
    ├── app.ts         monta o Express (dependências injetadas → fácil de testar)
    └── server.ts      sobe o servidor e faz o encerramento gracioso
```
