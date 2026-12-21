'use client';

import { Loader2, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useId, useRef, useState } from 'react';
import { AvisoFlutuante, type Aviso } from '@/components/aviso-flutuante';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { configDaAcao, ORDEM_EXIBICAO } from '@/lib/acoes';
import type { AcaoIndisponivel, AcaoPermitida, AcaoTransicao, SolicitacaoDetalhe } from '@/lib/api/tipos';
import type { Etapa } from '@/lib/etapas';
import { formatarMoeda } from '@/lib/formatacao';
import { cn } from '@/lib/utils';

interface Props {
  solicitacaoId: string;
  /** Lista que o BACK-END autorizou para este usuário. O componente não decide permissão nenhuma. */
  acoesPermitidas: AcaoPermitida[];
  destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>>;
  /**
   * Ações a que o usuário tem direito mas que falham por uma pré-condição. Aparecem DESABILITADAS, com o motivo
   * escrito logo abaixo (e ligado ao botão por aria-describedby), em vez de sumirem sem explicação.
   */
  acoesIndisponiveis?: AcaoIndisponivel[];
  /** Dados da confirmação de AVANCAR_COTACAO: o que o usuário está prestes a confirmar. */
  avanco?: { versaoCotacoes: number; valorSelecionado: string | null; limiteDispensa: number };
  /** Recebe o detalhe atualizado devolvido pela própria transição (a tela se atualiza sem esperar nova busca). */
  aoAtualizar?: (detalhe: SolicitacaoDetalhe) => void;
}

/** A resposta da transição é o detalhe já atualizado; confere o essencial antes de confiar nela. */
function pareceDetalhe(valor: unknown): valor is SolicitacaoDetalhe {
  const v = valor as Partial<SolicitacaoDetalhe> | null;
  return !!v && typeof v.id === 'string' && typeof v.etapaAtual === 'string' && Array.isArray(v.acoesPermitidas) && Array.isArray(v.historico);
}

const TEXTO_MAXIMO = 1000;

export function PainelAcoes({ solicitacaoId, acoesPermitidas, destinoDasAcoes, acoesIndisponiveis = [], avanco, aoAtualizar }: Props) {
  const router = useRouter();
  const idCampo = useId();
  const [acaoAberta, setAcaoAberta] = useState<AcaoTransicao | null>(null);
  const [texto, setTexto] = useState('');
  const [erroCampo, setErroCampo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [emEnvio, setEmEnvio] = useState<AcaoTransicao | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  // Trava síncrona: `enviando` (estado) só muda no próximo render, então dois cliques seguidos
  // poderiam passar. A ref muda na hora e bloqueia o segundo clique.
  const travado = useRef(false);
  const fecharAviso = useCallback(() => setAviso(null), []);

  const motivos = new Map(acoesIndisponiveis.map((i) => [i.acao, i.motivo]));
  // Permitidas e indisponíveis na mesma ordem de exibição (a indisponível ocupa o lugar do botão que apareceria).
  const transicoes = ORDEM_EXIBICAO.filter((a) => acoesPermitidas.includes(a) || motivos.has(a));
  const podeEditar = acoesPermitidas.includes('EDITAR');
  const configAberta = acaoAberta ? configDaAcao(acaoAberta, destinoDasAcoes[acaoAberta]) : null;

  function fecharDialogo() {
    setAcaoAberta(null);
    setTexto('');
    setErroCampo(null);
  }

  function clicar(acao: AcaoTransicao) {
    setAviso(null);
    const config = configDaAcao(acao, destinoDasAcoes[acao]);
    if (config.modo === 'direta') void executar(acao);
    else setAcaoAberta(acao);
  }

  async function executar(acao: AcaoTransicao, textoInformado?: string) {
    if (travado.current) return; // clique duplo: o segundo é ignorado
    travado.current = true;
    setEnviando(true);
    setEmEnvio(acao);
    setErroCampo(null);
    const config = configDaAcao(acao, destinoDasAcoes[acao]);
    try {
      const resposta = await fetch(`/api/solicitacoes/${solicitacaoId}/transicao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao,
          ...(config.campo && textoInformado ? { [config.campo]: textoInformado } : {}),
          // O avanço da cotação vale só para a versão que a pessoa viu na confirmação (outra alteração → 409).
          ...(acao === 'AVANCAR_COTACAO' && avanco ? { versaoCotacoes: avanco.versaoCotacoes } : {}),
        }),
      });

      if (resposta.redirected || resposta.status === 401) {
        router.push('/login?aviso=sessao-expirada');
        return;
      }

      if (resposta.ok) {
        fecharDialogo();
        setAviso({ tipo: 'sucesso', texto: config.sucesso });
        // 1) Atualiza a tela na hora com o que a PRÓPRIA transição devolveu (não depende de nova ida ao servidor).
        const detalhe: unknown = await resposta.json().catch(() => null);
        if (pareceDetalhe(detalhe)) aoAtualizar?.(detalhe);
        // 2) Em segundo plano, reconcilia com o servidor (se esta chamada demorar, a tela já está certa).
        router.refresh();
        return;
      }

      const corpo = (await resposta.json().catch(() => null)) as { mensagem?: string } | null;
      if (resposta.status === 422 && acaoAberta) {
        setErroCampo(corpo?.mensagem ?? 'Os dados informados não foram aceitos.'); // fica no diálogo, para corrigir
        return;
      }
      fecharDialogo();
      if (resposta.status === 409) {
        setAviso({ tipo: 'erro', texto: 'Esta solicitação foi alterada por outra pessoa. Atualizamos os dados na tela; confira a situação atual antes de tentar de novo.' });
        router.refresh();
      } else if (resposta.status === 403) {
        setAviso({ tipo: 'erro', texto: 'Você não tem permissão para executar esta ação.' });
        router.refresh();
      } else if (resposta.status === 404) {
        setAviso({ tipo: 'erro', texto: 'Esta solicitação não está mais disponível.' });
        router.refresh();
      } else {
        setAviso({ tipo: 'erro', texto: corpo?.mensagem ?? 'Não foi possível concluir a ação agora. Tente novamente.' });
      }
    } catch {
      fecharDialogo();
      setAviso({ tipo: 'erro', texto: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.' });
    } finally {
      travado.current = false;
      setEnviando(false);
      setEmEnvio(null);
    }
  }

  function confirmarTexto(evento: React.FormEvent) {
    evento.preventDefault();
    if (!acaoAberta) return;
    const limpo = texto.trim();
    if (!limpo) {
      setErroCampo(`Preencha o campo: ${configAberta?.rotuloCampo?.toLowerCase().replace('?', '') ?? 'texto'} é obrigatório.`);
      return;
    }
    void executar(acaoAberta, limpo);
  }

  const temBarra = podeEditar || transicoes.length > 0;

  return (
    <div>
      <AvisoFlutuante aviso={aviso} aoFechar={fecharAviso} />

      {temBarra && (
        // No celular a barra fica fixa no rodapé; de lg para cima ela volta ao fluxo da página.
        <div
          role="group"
          aria-label="Ações da solicitação"
          className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none"
        >
          <div className="flex flex-wrap gap-2 [&>*]:min-h-11 [&>*]:flex-1 lg:[&>*]:flex-none">
            {podeEditar && (
              <Link href={`/solicitacoes/${solicitacaoId}/editar`} className={cn(buttonVariants({ variant: 'outline' }), 'justify-center')}>
                <Pencil aria-hidden="true" />
                Editar
              </Link>
            )}
            {transicoes.map((acao) => {
              const config = configDaAcao(acao, destinoDasAcoes[acao]);
              const motivo = motivos.get(acao);
              if (motivo !== undefined) {
                const idMotivo = `${idCampo}-motivo-${acao}`;
                return (
                  <div key={acao} className="flex flex-col gap-1">
                    <Button type="button" variant={config.variante} disabled aria-describedby={idMotivo}>
                      {config.rotulo}
                    </Button>
                    <p id={idMotivo} className="text-xs text-muted-foreground lg:max-w-64">
                      {motivo}
                    </p>
                  </div>
                );
              }
              return (
                <Button key={acao} type="button" variant={config.variante} disabled={enviando} onClick={() => clicar(acao)}>
                  {emEnvio === acao && acaoAberta === null ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                  {config.rotulo}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {/* Reprovar e Devolver: texto obrigatório */}
      <Dialog open={configAberta?.modo === 'texto'} onOpenChange={(aberto) => { if (!aberto && !enviando) fecharDialogo(); }}>
        <DialogContent>
          <form onSubmit={confirmarTexto} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{configAberta?.tituloDialogo}</DialogTitle>
              <DialogDescription>{configAberta?.ajudaCampo}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor={idCampo}>{configAberta?.rotuloCampo}</Label>
              <Textarea
                id={idCampo}
                value={texto}
                onChange={(e) => { setTexto(e.target.value); if (erroCampo) setErroCampo(null); }}
                maxLength={TEXTO_MAXIMO}
                rows={4}
                required
                aria-required="true"
                aria-invalid={erroCampo ? true : undefined}
                aria-describedby={erroCampo ? `${idCampo}-erro` : undefined}
                disabled={enviando}
              />
              <div className="flex items-start justify-between gap-2 text-xs">
                <p id={`${idCampo}-erro`} role="alert" className="text-destructive">
                  {erroCampo}
                </p>
                <span className="shrink-0 text-muted-foreground" aria-hidden="true">
                  {texto.length}/{TEXTO_MAXIMO}
                </span>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={fecharDialogo} disabled={enviando}>
                Voltar
              </Button>
              <Button type="submit" variant={configAberta?.variante === 'destructive' ? 'destructive' : 'default'} disabled={enviando}>
                {enviando && <Loader2 className="animate-spin" aria-hidden="true" />}
                {enviando ? 'Enviando…' : configAberta?.textoConfirmar}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancelar: confirmação */}
      <AlertDialog open={configAberta?.modo === 'confirmacao'} onOpenChange={(aberto) => { if (!aberto && !enviando) fecharDialogo(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{configAberta?.tituloDialogo}</AlertDialogTitle>
            {acaoAberta === 'AVANCAR_COTACAO' ? (
              <AlertDialogDescription asChild>
                <div className="space-y-2">
                  {avanco?.valorSelecionado != null && (
                    <p>
                      Cotação selecionada: <strong className="tabular-nums">{formatarMoeda(Number(avanco.valorSelecionado))}</strong>.
                    </p>
                  )}
                  <p>
                    Limite de dispensa da aprovação financeira: <strong className="tabular-nums">{formatarMoeda(avanco?.limiteDispensa ?? 0)}</strong>
                    {' '}(valores até esse limite, inclusive, concluem sem passar pelo financeiro).
                  </p>
                  <p>
                    {destinoDasAcoes.AVANCAR_COTACAO === 'CONCLUIDA'
                      ? 'O valor está dentro do limite: a solicitação será concluída.'
                      : 'O valor está acima do limite: a solicitação será encaminhada ao financeiro.'}
                  </p>
                </div>
              </AlertDialogDescription>
            ) : (
              <AlertDialogDescription>
                A solicitação ficará cancelada e não poderá ser reaberta. Essa ação fica registrada no histórico.
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          {erroCampo && (
            <p role="alert" className="text-sm text-destructive">
              {erroCampo}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={enviando}>Voltar</AlertDialogCancel>
            <Button type="button" variant={configAberta?.variante === 'destructive' || acaoAberta === 'CANCELAR' ? 'destructive' : 'default'} disabled={enviando} onClick={() => acaoAberta && void executar(acaoAberta)}>
              {enviando && <Loader2 className="animate-spin" aria-hidden="true" />}
              {enviando ? 'Enviando…' : configAberta?.textoConfirmar}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

