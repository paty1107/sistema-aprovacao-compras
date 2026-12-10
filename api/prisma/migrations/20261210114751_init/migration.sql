-- CreateEnum
CREATE TYPE "Perfil" AS ENUM ('SOLICITANTE', 'GESTOR', 'COMPRAS', 'FINANCEIRO', 'ADMIN');

-- CreateEnum
CREATE TYPE "Etapa" AS ENUM ('RASCUNHO', 'APROVACAO_GESTOR', 'COTACAO', 'APROVACAO_FINANCEIRA', 'CONCLUIDA', 'REPROVADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "TipoNotificacao" AS ENUM ('PRAZO_PROXIMO', 'PRAZO_ESTOURADO');

-- CreateTable
CREATE TABLE "departamentos" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "gestorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departamentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senhaHash" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "departamentoId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "solicitacoes" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "titulo" TEXT NOT NULL,
    "justificativa" TEXT NOT NULL,
    "etapaAtual" "Etapa" NOT NULL DEFAULT 'RASCUNHO',
    "etapaIniciadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "solicitanteId" TEXT NOT NULL,
    "departamentoId" TEXT NOT NULL,
    "motivoReprovacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "solicitacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "itens_solicitacao" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "valorUnitarioEstimado" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "itens_solicitacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anexos" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "nomeOriginal" TEXT NOT NULL,
    "nomeArquivo" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "tamanhoBytes" INTEGER NOT NULL,
    "enviadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anexos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cotacoes" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "fornecedor" TEXT NOT NULL,
    "valorTotal" DECIMAL(12,2) NOT NULL,
    "prazoEntregaDias" INTEGER NOT NULL,
    "observacao" TEXT,
    "selecionada" BOOLEAN NOT NULL DEFAULT false,
    "criadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cotacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historico_etapas" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "etapaOrigem" "Etapa",
    "etapaDestino" "Etapa" NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "comentario" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historico_etapas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configuracoes_sla" (
    "etapa" "Etapa" NOT NULL,
    "prazoHoras" INTEGER NOT NULL,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "configuracoes_sla_pkey" PRIMARY KEY ("etapa")
);

-- CreateTable
CREATE TABLE "configuracao_sistema" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "limiteDispensaAprovacaoFinanceira" DECIMAL(12,2) NOT NULL,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "configuracao_sistema_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacoes_enviadas" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "historicoEtapaId" TEXT NOT NULL,
    "tipo" "TipoNotificacao" NOT NULL,
    "enviadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notificacoes_enviadas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "departamentos_nome_key" ON "departamentos"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");

-- CreateIndex
CREATE INDEX "usuarios_departamentoId_idx" ON "usuarios"("departamentoId");

-- CreateIndex
CREATE UNIQUE INDEX "solicitacoes_numero_key" ON "solicitacoes"("numero");

-- CreateIndex
CREATE INDEX "solicitacoes_etapaAtual_idx" ON "solicitacoes"("etapaAtual");

-- CreateIndex
CREATE INDEX "solicitacoes_solicitanteId_idx" ON "solicitacoes"("solicitanteId");

-- CreateIndex
CREATE INDEX "solicitacoes_departamentoId_idx" ON "solicitacoes"("departamentoId");

-- CreateIndex
CREATE INDEX "itens_solicitacao_solicitacaoId_idx" ON "itens_solicitacao"("solicitacaoId");

-- CreateIndex
CREATE UNIQUE INDEX "anexos_nomeArquivo_key" ON "anexos"("nomeArquivo");

-- CreateIndex
CREATE INDEX "anexos_solicitacaoId_idx" ON "anexos"("solicitacaoId");

-- CreateIndex
CREATE INDEX "cotacoes_solicitacaoId_idx" ON "cotacoes"("solicitacaoId");

-- CreateIndex
CREATE INDEX "historico_etapas_solicitacaoId_criadoEm_idx" ON "historico_etapas"("solicitacaoId", "criadoEm");

-- CreateIndex
CREATE INDEX "notificacoes_enviadas_solicitacaoId_idx" ON "notificacoes_enviadas"("solicitacaoId");

-- CreateIndex
CREATE UNIQUE INDEX "notificacoes_enviadas_historicoEtapaId_tipo_key" ON "notificacoes_enviadas"("historicoEtapaId", "tipo");

-- AddForeignKey
ALTER TABLE "departamentos" ADD CONSTRAINT "departamentos_gestorId_fkey" FOREIGN KEY ("gestorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_departamentoId_fkey" FOREIGN KEY ("departamentoId") REFERENCES "departamentos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_solicitanteId_fkey" FOREIGN KEY ("solicitanteId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_departamentoId_fkey" FOREIGN KEY ("departamentoId") REFERENCES "departamentos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itens_solicitacao" ADD CONSTRAINT "itens_solicitacao_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "solicitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anexos" ADD CONSTRAINT "anexos_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "solicitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anexos" ADD CONSTRAINT "anexos_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cotacoes" ADD CONSTRAINT "cotacoes_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "solicitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cotacoes" ADD CONSTRAINT "cotacoes_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historico_etapas" ADD CONSTRAINT "historico_etapas_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "solicitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historico_etapas" ADD CONSTRAINT "historico_etapas_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacoes_enviadas" ADD CONSTRAINT "notificacoes_enviadas_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "solicitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacoes_enviadas" ADD CONSTRAINT "notificacoes_enviadas_historicoEtapaId_fkey" FOREIGN KEY ("historicoEtapaId") REFERENCES "historico_etapas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
