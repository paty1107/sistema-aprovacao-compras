'use client';

import { useCallback, useEffect, useState } from 'react';
import { AvisoFlutuante, type Aviso } from '@/components/aviso-flutuante';
import { AvisoDevolucao } from '@/components/detalhe/aviso-devolucao';
import { CabecalhoDetalhe } from '@/components/detalhe/cabecalho';
import { Anexos, Cotacoes, DadosGerais, Itens, LinhaDoTempo } from '@/components/detalhe/secoes';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

interface Props {
  /** Detalhe buscado pelo servidor. */
  inicial: SolicitacaoDetalhe;
  /** Instante do servidor (para o selo "Atrasada" ser igual no servidor e no navegador). */
  agoraIso: string;
  /** Vindo da tela de edição (?aviso=): mensagem de sucesso depois de salvar. */
  avisoInicial?: string;
}

export const AVISOS_DE_SALVAMENTO: Record<string, string> = {
  criada: 'Rascunho criado com sucesso.',
  salva: 'Alterações salvas com sucesso.',
  enviada: 'Solicitação enviada para aprovação.',
};

/**
 * Mantém o detalhe em estado do cliente. Depois de uma ação, a própria resposta da transição traz o
 * detalhe atualizado e a tela troca na hora; o `router.refresh()` em segundo plano só reconcilia.
 * Assim a atualização não depende de uma segunda ida ao servidor (que pode demorar ou falhar).
 */
export function DetalheSolicitacao({ inicial, agoraIso, avisoInicial }: Props) {
  const [sol, setSol] = useState(inicial);
  const [recebido, setRecebido] = useState(inicial);
  // Quando o servidor entrega dados novos (refresh), eles passam a valer. (Padrão do React para derivar estado de props.)
  if (inicial !== recebido) {
    setRecebido(inicial);
    setSol(inicial);
  }
  const texto = avisoInicial ? AVISOS_DE_SALVAMENTO[avisoInicial] : undefined;
  const [aviso, setAviso] = useState<Aviso | null>(texto ? { tipo: 'sucesso', texto } : null);
  const fecharAviso = useCallback(() => setAviso(null), []);
  useEffect(() => {
    // Tira ?aviso= do endereço: recarregar a página (F5) não repete a mensagem.
    if (texto) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [texto]);
  const agora = new Date(agoraIso);
  const temAcoes = sol.acoesPermitidas.some((a) => a !== 'GERENCIAR_COTACOES') || (sol.acoesIndisponiveis ?? []).length > 0;

  return (
    // No celular a barra de ações é fixa no rodapé: o espaço extra evita que ela cubra o fim do conteúdo.
    <article aria-labelledby="titulo-pagina" className={temAcoes ? 'space-y-5 pb-28 lg:pb-0' : 'space-y-5'}>
      <CabecalhoDetalhe sol={sol} agora={agora} aoAtualizar={setSol} />
      <AvisoDevolucao sol={sol} />
      <AvisoFlutuante aviso={aviso} aoFechar={fecharAviso} />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <DadosGerais sol={sol} />
          <Itens sol={sol} />
          <Cotacoes sol={sol} aoAtualizar={setSol} />
          <Anexos sol={sol} />
        </div>
        <div>
          <LinhaDoTempo sol={sol} />
        </div>
      </div>
    </article>
  );
}
