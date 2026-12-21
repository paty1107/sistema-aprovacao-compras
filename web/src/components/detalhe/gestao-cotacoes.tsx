'use client';

import { centavosParaDecimal, cotacaoSchema, digitadoParaCentavos } from '@flowdesk/contrato';
import { CircleCheck, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useId, useRef, useState } from 'react';
import { AvisoFlutuante, type Aviso } from '@/components/aviso-flutuante';
import { ListaCotacoes } from '@/components/detalhe/lista-cotacoes';
import { CampoTexto } from '@/components/formulario/campo-texto';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  criarCotacao, editarCotacao, removerCotacao, selecionarCotacao, type CorpoCotacao, type ResultadoChamada,
} from '@/lib/api/navegador';
import type { CotacaoDetalhe, SolicitacaoDetalhe } from '@/lib/api/tipos';
import { centavosParaTexto } from '@/lib/formulario';

interface Props {
  sol: SolicitacaoDetalhe;
  aoAtualizar: (detalhe: SolicitacaoDetalhe) => void;
}

type Campo = 'fornecedor' | 'valor' | 'prazo' | 'observacao';
type Erros = Partial<Record<Campo, string>>;
interface Rascunho {
  fornecedor: string;
  /** Como a pessoa digita: "1.234,56". */
  valor: string;
  prazo: string;
  observacao: string;
}
const VAZIO: Rascunho = { fornecedor: '', valor: '', prazo: '', observacao: '' };
const CAMPO_DA_API: Record<string, Campo> = { fornecedor: 'fornecedor', valorTotal: 'valor', prazoEntregaDias: 'prazo', observacao: 'observacao' };

function paraRascunho(c: CotacaoDetalhe): Rascunho {
  const centavos = digitadoParaCentavos(c.valorTotal.replace('.', ','));
  return { fornecedor: c.fornecedor, valor: centavos === null ? c.valorTotal : centavosParaTexto(centavos), prazo: String(c.prazoEntregaDias), observacao: c.observacao ?? '' };
}

/** Valida com o MESMO schema da API (pacote compartilhado) e devolve o corpo pronto ou o erro de cada campo. */
function validar(r: Rascunho): { corpo: CorpoCotacao } | { erros: Erros } {
  const centavos = digitadoParaCentavos(r.valor);
  const prazoTexto = r.prazo.trim();
  const resultado = cotacaoSchema.safeParse({
    fornecedor: r.fornecedor,
    // Texto que não é número não pode virar "0": segue como veio, e o schema responde com a mensagem do formato.
    valorTotal: r.valor.trim() === '' ? '' : centavos === null ? r.valor.trim() : centavosParaDecimal(centavos),
    prazoEntregaDias: prazoTexto === '' ? undefined : /^\d+$/.test(prazoTexto) ? Number(prazoTexto) : Number.NaN,
    observacao: r.observacao,
  });
  if (resultado.success) {
    const { fornecedor, valorTotal, prazoEntregaDias, observacao } = resultado.data;
    return { corpo: { fornecedor, valorTotal, prazoEntregaDias, ...(observacao ? { observacao } : {}) } };
  }
  const erros: Erros = {};
  for (const i of resultado.error.issues) {
    const campo = CAMPO_DA_API[String(i.path[0])];
    if (campo && !erros[campo]) erros[campo] = i.message; // a primeira mensagem de cada campo
  }
  return { erros };
}

/**
 * Gestão das cotações para COMPRAS na etapa COTAÇÃO: adicionar, editar, remover (com confirmação) e escolher a vencedora.
 * Cada operação manda a VERSÃO das cotações que a tela leu; se outra pessoa mexeu antes, a API responde 409 e a tela
 * recarrega os dados em vez de sobrescrever o trabalho dela. Quem decide permissão e etapa é a API (`GERENCIAR_COTACOES`).
 */
export function GestaoCotacoes({ sol, aoAtualizar }: Props) {
  const router = useRouter();
  const id = useId();
  const [formulario, setFormulario] = useState<{ cotacao: CotacaoDetalhe | null } | null>(null);
  const [dados, setDados] = useState<Rascunho>(VAZIO);
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [remocao, setRemocao] = useState<CotacaoDetalhe | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const travado = useRef(false); // trava síncrona contra clique duplo (o estado só muda no próximo render)
  const fecharAviso = useCallback(() => setAviso(null), []);

  const editando = formulario?.cotacao ?? null;

  function abrirNovo() {
    setAviso(null);
    setDados(VAZIO);
    setErros({});
    setErroGeral(null);
    setFormulario({ cotacao: null });
  }
  function abrirEdicao(c: CotacaoDetalhe) {
    setAviso(null);
    setDados(paraRascunho(c));
    setErros({});
    setErroGeral(null);
    setFormulario({ cotacao: c });
  }
  const mudar = (campo: Campo) => (valor: string) => {
    setDados((d) => ({ ...d, [campo]: valor }));
    if (erros[campo]) setErros((e) => ({ ...e, [campo]: undefined }));
  };

  /** Resultado comum: sucesso troca a tela na hora; 409 recarrega; o resto vira mensagem. Devolve true se deu certo. */
  async function executar(operacao: () => Promise<ResultadoChamada<SolicitacaoDetalhe>>, sucesso: string, aoFalhar?: (r: Extract<ResultadoChamada<SolicitacaoDetalhe>, { ok: false }>) => boolean): Promise<boolean> {
    if (travado.current) return false;
    travado.current = true;
    setOcupado(true);
    try {
      const r = await operacao();
      if (r.ok) {
        aoAtualizar(r.dados);
        setAviso({ tipo: 'sucesso', texto: sucesso });
        router.refresh(); // reconcilia em segundo plano
        return true;
      }
      if (r.status === 401) {
        router.push('/login?aviso=sessao-expirada');
        return false;
      }
      if (aoFalhar?.(r)) return false; // a tela de origem tratou (ex.: erros por campo)
      if (r.status === 409) {
        setFormulario(null);
        setRemocao(null);
        setAviso({ tipo: 'erro', texto: 'As cotações foram alteradas por outra pessoa. Atualizamos a tela com a versão atual; confira e tente de novo.' });
        router.refresh();
      } else if (r.status === 403) {
        setAviso({ tipo: 'erro', texto: 'Você não tem permissão para alterar as cotações.' });
        router.refresh();
      } else {
        setAviso({ tipo: 'erro', texto: r.mensagem });
      }
      return false;
    } finally {
      travado.current = false;
      setOcupado(false);
    }
  }

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const v = validar(dados);
    if ('erros' in v) {
      setErros(v.erros);
      setErroGeral(null);
      return;
    }
    const ok = await executar(
      () => (editando ? editarCotacao(sol.id, editando.id, v.corpo, sol.versaoCotacoes) : criarCotacao(sol.id, v.corpo, sol.versaoCotacoes)),
      editando ? 'Cotação atualizada.' : 'Cotação adicionada.',
      (r) => {
        if (r.status === 422) {
          const porCampo: Erros = {};
          for (const d of r.detalhes ?? []) {
            const campo = CAMPO_DA_API[d.campo];
            if (campo && !porCampo[campo]) porCampo[campo] = d.mensagem;
          }
          setErros(porCampo);
          setErroGeral(Object.keys(porCampo).length === 0 ? r.mensagem : null);
          return true;
        }
        return false;
      },
    );
    if (ok) setFormulario(null);
  }

  async function confirmarRemocao() {
    if (!remocao) return;
    const alvo = remocao;
    const ok = await executar(() => removerCotacao(sol.id, alvo.id, sol.versaoCotacoes), `Cotação de ${alvo.fornecedor} removida.`);
    if (ok) setRemocao(null);
  }

  return (
    <div className="space-y-3">
      <AvisoFlutuante aviso={aviso} aoFechar={fecharAviso} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Registre as cotações recebidas e selecione a vencedora para poder avançar.</p>
        <Button type="button" onClick={abrirNovo} className="min-h-11" disabled={ocupado}>
          <Plus aria-hidden="true" />
          Adicionar cotação
        </Button>
      </div>

      {sol.cotacoes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma cotação registrada.</p>
      ) : (
        <ListaCotacoes
          sol={sol}
          acoes={(c) => (
            <>
              {!c.selecionada && (
                <Button type="button" size="sm" className="min-h-10" disabled={ocupado} onClick={() => void executar(() => selecionarCotacao(sol.id, c.id, sol.versaoCotacoes), `Cotação de ${c.fornecedor} selecionada.`)}>
                  <CircleCheck aria-hidden="true" />
                  Selecionar{' '}
                  <span className="sr-only">{c.fornecedor} como vencedora</span>
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" className="min-h-10" disabled={ocupado} onClick={() => abrirEdicao(c)}>
                <Pencil aria-hidden="true" />
                Editar{' '}
                <span className="sr-only">cotação de {c.fornecedor}</span>
              </Button>
              <Button type="button" size="sm" variant="outline" className="min-h-10" disabled={ocupado} onClick={() => { setAviso(null); setRemocao(c); }}>
                <Trash2 aria-hidden="true" />
                Remover{' '}
                <span className="sr-only">cotação de {c.fornecedor}</span>
              </Button>
            </>
          )}
        />
      )}

      <Dialog open={formulario !== null} onOpenChange={(aberto) => { if (!aberto && !ocupado) setFormulario(null); }}>
        <DialogContent>
          <form onSubmit={(e) => void salvar(e)} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editando ? 'Editar cotação' : 'Adicionar cotação'}</DialogTitle>
              <DialogDescription>Informe o fornecedor, o valor total e o prazo de entrega.</DialogDescription>
            </DialogHeader>
            <CampoTexto id={`${id}-fornecedor`} rotulo="Fornecedor" valor={dados.fornecedor} aoMudar={mudar('fornecedor')} erro={erros.fornecedor} max={120} autoComplete="off" />
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoTexto id={`${id}-valor`} rotulo="Valor total (R$)" valor={dados.valor} aoMudar={mudar('valor')} erro={erros.valor} dica="Ex.: 1.234,56" autoComplete="off" />
              <CampoTexto id={`${id}-prazo`} rotulo="Prazo de entrega (dias)" valor={dados.prazo} aoMudar={mudar('prazo')} erro={erros.prazo} autoComplete="off" />
            </div>
            <CampoTexto id={`${id}-obs`} rotulo="Observações" valor={dados.observacao} aoMudar={mudar('observacao')} erro={erros.observacao} max={500} multilinha linhas={3} opcional />
            {erroGeral && <p role="alert" className="text-sm font-medium text-destructive">{erroGeral}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormulario(null)} disabled={ocupado}>Voltar</Button>
              <Button type="submit" disabled={ocupado}>
                {ocupado && <Loader2 className="animate-spin" aria-hidden="true" />}
                {ocupado ? 'Salvando…' : editando ? 'Salvar alterações' : 'Adicionar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={remocao !== null} onOpenChange={(aberto) => { if (!aberto && !ocupado) setRemocao(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover esta cotação?</AlertDialogTitle>
            <AlertDialogDescription>
              A cotação de {remocao?.fornecedor} será removida
              {remocao?.selecionada ? ' e, como é a selecionada, a solicitação ficará sem cotação selecionada' : ''}. Não dá para desfazer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={ocupado}>Voltar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={ocupado} onClick={() => void confirmarRemocao()}>
              {ocupado && <Loader2 className="animate-spin" aria-hidden="true" />}
              {ocupado ? 'Removendo…' : 'Sim, remover'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
