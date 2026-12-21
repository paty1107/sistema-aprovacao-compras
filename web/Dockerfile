# syntax=docker/dockerfile:1
# Contexto de build: a RAIZ do repositório (npm workspaces + pacote @flowdesk/contrato).
#   docker build -f web/Dockerfile -t flowdesk-web .

ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app

# 1) Dependências: só os manifestos primeiro, para o `npm ci` ficar em cache.
FROM base AS compilar
COPY package.json package-lock.json ./
COPY packages/contrato/package.json packages/contrato/
COPY web/package.json web/
RUN npm ci -w @flowdesk/web -w @flowdesk/contrato --ignore-scripts

# 2) Compilação. NEXT_PUBLIC_* é gravada no JavaScript do navegador em tempo de build, por isso é um ARG
#    (é só o quadro de demonstração do login; não é segredo). Todo o resto é lido em tempo de execução.
COPY packages/contrato packages/contrato
COPY web web
ARG NEXT_PUBLIC_MODO_DEMO=false
ENV NEXT_PUBLIC_MODO_DEMO=${NEXT_PUBLIC_MODO_DEMO} \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w @flowdesk/contrato && npm run build -w @flowdesk/web

# 3) Imagem final: o output "standalone" já traz o servidor e SÓ as dependências de produção que o app usa
#    (o Next rastreia os imports), então não precisa de `npm ci` aqui nem da pasta node_modules inteira.
FROM base AS final
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=compilar --chown=node:node /app/web/.next/standalone ./
COPY --from=compilar --chown=node:node /app/web/.next/static web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "web/server.js"]
