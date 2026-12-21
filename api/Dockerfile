# syntax=docker/dockerfile:1
# Contexto de build: a RAIZ do repositório (npm workspaces + pacote @flowdesk/contrato).
#   docker build -f api/Dockerfile --target final -t flowdesk-api .
#   docker build -f api/Dockerfile --target migrar -t flowdesk-migrar .

ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app

# ---------------------------------------------------------------------------------------------------------
# 1) Dependências de desenvolvimento + compilação. Primeiro só os manifestos: enquanto package*.json não
#    mudam, a camada do `npm ci` vem do cache, mesmo que o código mude.
FROM base AS compilar
COPY package.json package-lock.json ./
COPY packages/contrato/package.json packages/contrato/
COPY api/package.json api/
# --ignore-scripts: o postinstall (prisma generate) precisa do schema, que só chega na camada seguinte.
RUN npm ci -w @flowdesk/api -w @flowdesk/contrato --ignore-scripts

COPY packages/contrato packages/contrato
COPY api api
RUN npm run build -w @flowdesk/contrato \
 && npm run prisma:generate -w @flowdesk/api \
 && npm run build -w @flowdesk/api

# ---------------------------------------------------------------------------------------------------------
# 2) Migrações (e seed de demonstração): precisa do CLI do Prisma, que é dependência de desenvolvimento.
#    Por isso é uma imagem à parte: a da API não carrega o CLI. Não roda como serviço, só como tarefa pontual.
FROM compilar AS migrar
ENV DATABASE_URL=""
WORKDIR /app/api
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------------------------------------
# 3) Só as dependências de produção.
FROM base AS dependencias-producao
COPY package.json package-lock.json ./
COPY packages/contrato/package.json packages/contrato/
COPY api/package.json api/
# --omit=optional: o Prisma CLI (e o TypeScript) entram como "peer opcional" do @prisma/client e, sem isso, o
# `--omit=dev` os deixa passar (~250 MB a mais). O cliente que a API usa em execução não precisa deles.
RUN npm ci -w @flowdesk/api -w @flowdesk/contrato --omit=dev --omit=optional --ignore-scripts && npm cache clean --force

# ---------------------------------------------------------------------------------------------------------
# 4) Imagem final: dependências de produção + código compilado. Sem compilador, sem CLI, sem testes, sem segredos.
FROM base AS final
ENV NODE_ENV=production \
    PORT=3001 \
    UPLOADS_DIR=/app/uploads
COPY --from=dependencias-producao /app/node_modules ./node_modules
COPY --from=compilar /app/packages/contrato/package.json packages/contrato/package.json
COPY --from=compilar /app/packages/contrato/dist packages/contrato/dist
COPY --from=compilar /app/api/package.json api/package.json
COPY --from=compilar /app/api/dist api/dist
# Pasta dos anexos: criada e entregue ao usuário `node` (um volume novo herda esse dono).
RUN mkdir -p /app/uploads && chown node:node /app/uploads
WORKDIR /app/api
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
