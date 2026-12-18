'use client';

import { useState } from 'react';
import { AvisoDevolucao } from '@/components/detalhe/aviso-devolucao';
import { CabecalhoDetalhe } from '@/components/detalhe/cabecalho';
import { Anexos, Cotacoes, DadosGerais, Itens, LinhaDoTempo } from '@/components/detalhe/secoes';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

interface Props {
  /** Detalhe buscado pelo servidor. */
  inicial: SolicitacaoDetalhe;
  /** Instante do servidor (para o selo "Atrasada" ser igual no servidor e no navegador). */
  agoraIso: string;
}

/**
 * Mantém o detalhe em estado do cliente. Depois de uma ação, a própria resposta da transição traz o
 * detalhe atualizado e a tela troca na hora; o `router.refresh()` em segundo plano só reconcilia.
 * Assim a atualização não depende de uma segunda ida ao servidor (que pode demorar ou falhar).
 */
export function DetalheSolicitacao({ inicial, agoraIso }: Props) {
  const [sol, setSol] = useState(inicial);
  const [recebido, setRecebido] = useState(inicial);
  // Quando o servidor entrega dados novos (refresh), eles passam a valer. (Padrão do React para derivar estado de props.)
  if (inicial !== recebido) {
    setRecebido(inicial);
    setSol(inicial);
  }
  const agora = new Date(agoraIso);
  const temAcoes = sol.acoesPermitidas.length > 0;

  return (
    // No celular a barra de ações é fixa no rodapé: o espaço extra evita que ela cubra o fim do conteúdo.
    <article aria-labelledby="titulo-pagina" className={temAcoes ? 'space-y-5 pb-28 lg:pb-0' : 'space-y-5'}>
      <CabecalhoDetalhe sol={sol} agora={agora} aoAtualizar={setSol} />
      <AvisoDevolucao sol={sol} />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <DadosGerais sol={sol} />
          <Itens sol={sol} />
          <Cotacoes sol={sol} />
          <Anexos sol={sol} />
        </div>
        <div>
          <LinhaDoTempo sol={sol} />
        </div>
      </div>
    </article>
  );
}
