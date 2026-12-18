'use client';

import { CircleAlert, CircleCheck, Loader2, Pencil, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { configDaAcao, ORDEM_EXIBICAO } from '@/lib/acoes';
import type { AcaoPermitida, AcaoTransicao } from '@/lib/api/tipos';
import type { Etapa } from '@/lib/etapas';
import { cn } from '@/lib/utils';

interface Props {
  solicitacaoId: string;
  /** Lista que o BACK-END autorizou para este usuário. O componente não decide permissão nenhuma. */
  acoesPermitidas: AcaoPermitida[];
  destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>>;
}

interface Aviso {
  tipo: 'sucesso' | 'erro';
  texto: string;
}

const TEXTO_MAXIMO = 1000;

export function PainelAcoes({ solicitacaoId, acoesPermitidas, destinoDasAcoes }: Props) {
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

  const transicoes = ORDEM_EXIBICAO.filter((a) => acoesPermitidas.includes(a));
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
        body: JSON.stringify({ acao, ...(config.campo && textoInformado ? { [config.campo]: textoInformado } : {}) }),
      });

      if (resposta.redirected || resposta.status === 401) {
        router.push('/login?aviso=sessao-expirada');
        return;
      }

      if (resposta.ok) {
        fecharDialogo();
        setAviso({ tipo: 'sucesso', texto: config.sucesso });
        router.refresh(); // o servidor busca de novo os dados e as ações permitidas da nova etapa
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
      {aviso && (
        <div
          role={aviso.tipo === 'erro' ? 'alert' : 'status'}
          className={cn(
            'fixed inset-x-3 bottom-24 z-40 flex items-start gap-2 rounded-md border p-3 text-sm shadow-lg lg:static lg:mb-3 lg:shadow-none',
            aviso.tipo === 'sucesso' ? 'border-green-300 bg-green-50 text-green-950' : 'border-red-300 bg-red-50 text-red-950',
          )}
        >
          {aviso.tipo === 'sucesso' ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          <p className="flex-1">{aviso.texto}</p>
          <button type="button" onClick={() => setAviso(null)} className="-m-1 rounded p-1 hover:bg-black/10" aria-label="Fechar aviso">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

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
            <AlertDialogDescription>
              A solicitação ficará cancelada e não poderá ser reaberta. Essa ação fica registrada no histórico.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {erroCampo && (
            <p role="alert" className="text-sm text-destructive">
              {erroCampo}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={enviando}>Voltar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={enviando} onClick={() => acaoAberta && void executar(acaoAberta)}>
              {enviando && <Loader2 className="animate-spin" aria-hidden="true" />}
              {enviando ? 'Cancelando…' : configAberta?.textoConfirmar}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

