import { Undo2 } from 'lucide-react';
import type { PassoHistorico, SolicitacaoDetalhe } from '@/lib/api/tipos';
import { formatarDataHora } from '@/lib/formatacao';

/** Última devolução do gestor: passo do histórico de APROVACAO_GESTOR de volta a RASCUNHO. */
export function ultimaDevolucao(historico: PassoHistorico[]): PassoHistorico | null {
  return [...historico].reverse().find((h) => h.etapaOrigem === 'APROVACAO_GESTOR' && h.etapaDestino === 'RASCUNHO') ?? null;
}

/**
 * Para o solicitante (dono, que é quem a API autoriza a editar): destaca no topo quem devolveu e por quê.
 * A decisão de mostrar vem da API (`devolvida` e `EDITAR` em acoesPermitidas), não de regra copiada aqui.
 */
export function AvisoDevolucao({ sol }: { sol: SolicitacaoDetalhe }) {
  if (!sol.devolvida || !sol.acoesPermitidas.includes('EDITAR')) return null;
  const passo = ultimaDevolucao(sol.historico);
  if (!passo) return null;
  return (
    <aside aria-labelledby="aviso-devolucao" className="flex items-start gap-3 rounded-lg border-2 border-orange-400 bg-orange-50 p-4 text-orange-950">
      <Undo2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1 text-sm">
        <p id="aviso-devolucao" className="font-semibold">
          Devolvida por {passo.usuario.nome}
          <span className="font-normal"> em {formatarDataHora(passo.criadoEm)}</span>
        </p>
        {passo.comentario && <p className="break-words whitespace-pre-wrap">“{passo.comentario}”</p>}
        <p>Ajuste a solicitação e envie novamente para aprovação.</p>
      </div>
    </aside>
  );
}
