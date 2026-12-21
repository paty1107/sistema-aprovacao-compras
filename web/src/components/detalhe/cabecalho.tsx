import { ArrowLeft, FileDown } from 'lucide-react';
import Link from 'next/link';
import { EtapaComRotulo } from '@/components/etapa-com-rotulo';
import { PainelAcoes } from '@/components/painel-acoes';
import { PrazoSolicitacao } from '@/components/prazo-solicitacao';
import { buttonVariants } from '@/components/ui/button';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';
import { cn } from '@/lib/utils';

export function CabecalhoDetalhe({ sol, agora, aoAtualizar }: { sol: SolicitacaoDetalhe; agora: Date; aoAtualizar?: (detalhe: SolicitacaoDetalhe) => void }) {
  return (
    <header className="space-y-4">
      <Link href="/solicitacoes" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-destaque hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar para a lista
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight break-words">
            <span className="tabular-nums text-muted-foreground">#{sol.numero}</span> {sol.titulo}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <EtapaComRotulo etapa={sol.etapaAtual} devolvida={sol.devolvida} />
            {sol.prazoEtapaAtual && (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Prazo da etapa:</span>
                <PrazoSolicitacao etapa={sol.etapaAtual} prazo={sol.prazoEtapaAtual} agora={agora} />
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-2">
          <a href={`/api/solicitacoes/${sol.id}/pdf`} download className={cn(buttonVariants({ variant: 'outline' }), 'min-h-11')}>
            <FileDown aria-hidden="true" />
            Baixar PDF
          </a>
          <PainelAcoes
            solicitacaoId={sol.id}
            acoesPermitidas={sol.acoesPermitidas}
            destinoDasAcoes={sol.destinoDasAcoes}
            acoesIndisponiveis={sol.acoesIndisponiveis}
            avanco={{ versaoCotacoes: sol.versaoCotacoes, valorSelecionado: sol.cotacoes.find((c) => c.selecionada)?.valorTotal ?? null, limiteDispensa: sol.limiteDispensa }}
            aoAtualizar={aoAtualizar}
          />
        </div>
      </div>

      {sol.etapaAtual === 'REPROVADA' && sol.motivoReprovacao && (
        <p role="note" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-950">
          <strong>Motivo da reprovação:</strong> {sol.motivoReprovacao}
        </p>
      )}
    </header>
  );
}
