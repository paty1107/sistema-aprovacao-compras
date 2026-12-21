-- Versão das cotações da solicitação: sobe a cada alteração (criar, editar, remover, selecionar).
-- O cliente devolve a versão que leu; se mudou, outra pessoa alterou as cotações e a API responde 409.
ALTER TABLE "solicitacoes" ADD COLUMN "versaoCotacoes" INTEGER NOT NULL DEFAULT 0;

-- No máximo UMA cotação selecionada por solicitação, garantido pelo próprio banco (índice único PARCIAL).
-- É a rede de segurança por baixo da transação de seleção: nem um bug nem uma corrida cria duas vencedoras.
CREATE UNIQUE INDEX "cotacoes_uma_selecionada_por_solicitacao" ON "cotacoes"("solicitacaoId") WHERE "selecionada" = true;
