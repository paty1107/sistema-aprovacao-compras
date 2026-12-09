# FlowDesk

Sistema de solicitações de compra com fluxo de aprovação por etapas.

> Projeto em construção — README completo (diagrama do fluxo, prints, como
> rodar, decisões técnicas) vem na etapa final de implementação.

## Stack

- **api**: Node.js, TypeScript, Express, Prisma, PostgreSQL, Zod, Nodemailer, node-cron
- **web**: Next.js (App Router), TypeScript, React, Tailwind CSS
- Testes: Vitest + Supertest (api), Vitest + Testing Library (web), Playwright (e2e)
- Docker: Postgres + Mailpit em desenvolvimento; api/web containerizados antes do deploy
