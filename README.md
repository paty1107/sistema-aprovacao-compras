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

cp web/.env.example web/.env.local
npm run dev -w web              # front-end em http://localhost:3000
```

Health-check: `GET http://localhost:3001/api/health` → `200` com o banco ok, `503` se o banco cair.

### Front-end (web)

Next.js (App Router) + Tailwind CSS + shadcn/ui. O navegador **nunca** fala direto com a API:

- O login é feito por um route handler do Next (`POST /api/auth/login`), que chama a API e grava o JWT
  em um cookie **httpOnly, Secure e SameSite=Lax**. O token não fica em `localStorage` e o JavaScript
  da página não consegue lê-lo.
- `src/proxy.ts` (o "middleware" do Next 16) protege as rotas: sem cookie → `/login`; token expirado →
  `/login` com o aviso "sua sessão expirou"; perfil sem acesso → `/solicitacoes`. A confirmação definitiva
  é feita pelo layout, que consulta `GET /api/auth/me` na API a cada renderização.
- Variáveis (`web/.env.example`): `API_URL` (somente servidor), `NEXT_PUBLIC_MODO_DEMO` e `ORIGENS_PERMITIDAS`.
  **Em produção** o login só aceita as origens listadas em `ORIGENS_PERMITIDAS` (lista fechada; sem ela, o
  login pelo navegador é recusado). Em desenvolvimento e no Codespaces nada precisa ser configurado.
  Com `NEXT_PUBLIC_MODO_DEMO=true`, a tela de login mostra o quadro "Usuários de demonstração"
  (um usuário por perfil, com a senha do seed) para quem for testar o sistema.

**No GitHub Codespaces:** rode `npm run dev -w api` e `npm run dev -w web` em dois terminais. Na aba
**Ports**, abra a porta **3000** (ícone de globo ou "Open in Browser"). Só a 3000 precisa ser aberta;
a API (3001) é chamada pelo servidor do Next, dentro do próprio Codespace.

### Usuários de exemplo (seed)

> **Senha de todos:** `Seed@123` — apenas para desenvolvimento local.

| E-mail                   | Perfil       | Departamento        |
|--------------------------|--------------|---------------------|
| alice@flowdesk.local     | SOLICITANTE  | TI                  |
| bruno@flowdesk.local     | SOLICITANTE  | TI                  |
| fernanda@flowdesk.local  | SOLICITANTE  | RH                  |
| helena@flowdesk.local    | SOLICITANTE  | Marketing           |
| julia@flowdesk.local     | SOLICITANTE  | Operações           |
| bob@flowdesk.local       | GESTOR       | TI (gestor)         |
| gustavo@flowdesk.local   | GESTOR       | RH (gestor)         |
| igor@flowdesk.local      | GESTOR       | Marketing (gestor)  |
| kleber@flowdesk.local    | GESTOR       | Operações (gestor)  |
| carol@flowdesk.local     | COMPRAS      | Compras             |
| dan@flowdesk.local       | FINANCEIRO   | Financeiro          |
| admin@flowdesk.local     | ADMIN        | —                   |

O seed cria 22 solicitações em todas as etapas (inclusive atrasadas, devolvidas, reprovadas e
canceladas) **pelos services da API**, com um relógio controlado para datas passadas coerentes.
**Atenção:** `npm run db:seed` apaga todas as solicitações existentes antes de recriá-las e
recusa rodar com `NODE_ENV=production`.

Login: `POST /api/auth/login` com `{ "email": "...", "senha": "Seed@123" }`

### Verificação (a mesma do CI)

```bash
npm run verificar    # lint + typecheck + testes de todos os workspaces
```

Rode antes de cada commit; o CI executa exatamente este script.

### Testes da API

```bash
npm test -w api
```

Os testes de integração usam um banco separado, `flowdesk_test` (no mesmo Postgres do
docker-compose), criado e migrado automaticamente antes da suíte. Para apontar para outro
banco, defina `TEST_DATABASE_URL`.

### Testes E2E (Playwright)

```bash
npx playwright install --with-deps chromium   # só na primeira vez
npm run e2e        # compila o front (next build) e roda a suíte
npm run e2e:ui     # o mesmo, no modo visual do Playwright
```

No Codespaces o `e2e:ui` abre o modo visual na porta **9323** (já com `--ui-host=0.0.0.0`):
abra essa porta na aba Portas do VS Code.

No CI, um teste que só passa na retentativa não fica escondido: vira aviso na tela do job, entra
no resumo e o relatório é guardado como artefato.

A suíte sobe a API real (porta 3201) e o front em modo produção, `next build` + `next start`
(porta 3200), nunca o `next dev`, contra um banco próprio, `flowdesk_e2e`, que o seed
(`e2e/seed/seed.ts`) recria a cada execução. Cada teste cria as solicitações de que precisa
(pela API, com título único), por isso os testes rodam em paralelo. Os seletores são por papel e
rótulo (`getByRole`, `getByLabel`) e não há esperas fixas. As telas principais também passam
pelo axe-core (falha em problemas sérios ou críticos). No CI o job `e2e` roda depois do
`verificar` e, se algo falhar, guarda o relatório, o trace, os prints e o vídeo como artefato.

### Rodando com Docker

Imagens de produção (build multi-stage, usuário não-root, `HEALTHCHECK`) e um compose próprio, separado do
`docker-compose.yml` de desenvolvimento, com nomes (`flowdesk-prod-*`) e portas que não colidem com o ambiente
de desenvolvimento: web em **8080**, API em `127.0.0.1:8081`, Postgres sem porta publicada.

```bash
cp .env.producao.example .env     # preencha POSTGRES_PASSWORD e JWT_SECRET (openssl rand -hex 32)
docker compose -f docker-compose.prod.yml up --build
# abre em http://localhost:8080
```

Ordem de subida: `postgres` (saudável) → `migrar` (`prisma migrate deploy`, termina) → `api` (saudável) → `web`.
Primeira inicialização do banco de produção (o banco novo vem vazio): defina `ADMIN_EMAIL`, `ADMIN_NOME` e
`ADMIN_SENHA` (mínimo de 12 caracteres) no `.env` e rode:

```bash
docker compose -f docker-compose.prod.yml --profile setup run --rm setup-producao   # fora do Docker: npm run setup:producao -w api
```

É um comando de **primeira inicialização**, idempotente:

- **Administrador:** só é criado se ainda não existir nenhum usuário com perfil ADMIN. Havendo qualquer ADMIN
  (mesmo com outro e-mail), não cria nada, não altera nada, mostra `Administrador já existe, nada alterado.` e
  termina com sucesso (código 0), sem nem exigir as variáveis `ADMIN_*`. A verificação e a criação são atômicas
  (trava no Postgres): duas execuções simultâneas num banco vazio criam um único administrador. Hoje não há tela
  para criar administradores nem para trocar senhas (veja "Limitações conhecidas / próximos passos"); este comando
  só cria o primeiro.
- **Configuração padrão:** cria o limite de dispensa (R$ 5.000) e o SLA de cada etapa se não existirem; o que já
  existe, e o que foi alterado depois, nunca é sobrescrito.
- **Segurança e erros:** a senha nunca é escrita em log nem em mensagem de erro. Sem ADMIN no banco e sem as
  variáveis (ou com senha curta, ou e-mail inválido), o comando para com uma mensagem clara, antes de tocar no banco.

Dados de demonstração (opcional, separado do setup; apaga solicitações existentes, não use com dados reais):

```bash
docker compose -f docker-compose.prod.yml --profile demo run --rm seed-demo   # senha dos usuários: Seed@123
```

Parar: `docker compose -f docker-compose.prod.yml down` (acrescente `-v` para apagar também o banco e os anexos).
Todas as variáveis estão documentadas em `.env.producao.example`; nenhuma é gravada nas imagens. O cookie de sessão é `Secure`: fora de `localhost`,
sirva o front por HTTPS (proxy reverso) e ajuste `WEB_URL`.

## Decisões técnicas

### SLA e prazo por etapa

Cada etapa não-terminal pode ter um prazo configurado em `ConfiguracaoSLA` (campo `prazoHoras`).
Ao entrar numa nova etapa, o campo `prazoEtapaAtual` da solicitação é calculado uma única vez:

```
prazoEtapaAtual = momento da transição + SLA da nova etapa
```

**O prazo não muda se o SLA for alterado depois.** Isso é intencional: o prazo reflete o
contrato vigente no momento em que a etapa começou. Alterar a configuração só afeta solicitações
que ainda vão entrar naquela etapa.

- `RASCUNHO` não tem SLA → `prazoEtapaAtual = null` (rascunhos nunca aparecem como atrasados).
- Etapas terminais (`CONCLUIDA`, `REPROVADA`, `CANCELADA`) → `prazoEtapaAtual = null`.
- O filtro `atrasadas=true` e o painel usam `prazoEtapaAtual < now`, aproveitando o índice da coluna.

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

## Limitações conhecidas / próximos passos

- **Gestão de usuários:** não existe tela (nem API) para o administrador criar, editar ou desativar usuários, criar
  outros administradores ou trocar senhas; o CRUD de usuários pelo ADMIN ficou como item opcional e não foi feito.
  Hoje os usuários vêm do seed (demonstração) e o primeiro administrador, do `setup:producao`, que só cria o
  primeiro. Alterações além disso exigem acesso direto ao banco. Próximo passo: tela de gestão de usuários para o
  ADMIN (criar, editar perfil e departamento, desativar, redefinir senha).
