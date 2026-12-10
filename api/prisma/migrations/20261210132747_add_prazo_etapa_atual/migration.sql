-- AlterTable
ALTER TABLE "solicitacoes" ADD COLUMN     "prazoEtapaAtual" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "solicitacoes_prazoEtapaAtual_idx" ON "solicitacoes"("prazoEtapaAtual");
