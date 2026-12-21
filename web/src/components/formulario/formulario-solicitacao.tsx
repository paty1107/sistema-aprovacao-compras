'use client';

import { ArrowLeft, Loader2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AvisoFlutuante, type Aviso } from '@/components/aviso-flutuante';
import { AnexosFormulario, type ArquivoRejeitado } from '@/components/formulario/anexos-formulario';
import { CampoTexto } from '@/components/formulario/campo-texto';
import { ItensFormulario } from '@/components/formulario/itens-formulario';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useAvisoSaida } from '@/hooks/use-aviso-saida';
import {
  criarRascunho, enviarAnexo, enviarParaAprovacao, removerAnexo, salvarRascunho, type ResultadoChamada,
} from '@/lib/api/navegador';
import type { AnexoDetalhe, SolicitacaoDetalhe } from '@/lib/api/tipos';
import {
  ANEXO_QUANTIDADE_MAXIMA, MENSAGENS_ANEXO, type CampoItem, type DadosForm, type ErrosForm, SEM_ERROS, assinatura, dadosIniciais, errosDeDetalhes,
  itemVazio, idCampoItem, dadosParaSalvar, paraPayload, primeiroCampoInvalido, problemaDoAnexo, temErros, validar,
} from '@/lib/formulario';
import { LIMITES } from '@flowdesk/contrato';

type Inicial = Pick<SolicitacaoDetalhe, 'id' | 'numero' | 'titulo' | 'justificativa' | 'itens' | 'anexos' | 'atualizadoEm'>;

interface Props {
  /** Ausente em /solicitacoes/nova; presente em /solicitacoes/[id]/editar. */
  inicial?: Inicial;
}

type Conflito = 'versao' | 'etapa' | null;

/**
 * Criar e editar solicitação (mesma tela). Pontos de atenção:
 *  - validação com o MESMO schema da API (@flowdesk/contrato); a API continua sendo a autoridade;
 *  - título, justificativa e itens vão numa única chamada (a API grava tudo numa transação);
 *  - trava síncrona contra clique duplo; 409 (outra aba/pessoa) com a edição preservada na tela;
 *  - aviso de alterações não salvas ao sair.
 */
export function FormularioSolicitacao({ inicial }: Props) {
  const router = useRouter();
  const [dadosBase] = useState<DadosForm>(() => dadosIniciais(inicial));
  const [dados, setDados] = useState<DadosForm>(dadosBase);
  const [erros, setErros] = useState<ErrosForm>(SEM_ERROS);
  const [salvo, setSalvo] = useState(() => assinatura(dadosBase));
  const [sol, setSol] = useState<{ id: string; atualizadoEm: string } | null>(inicial ? { id: inicial.id, atualizadoEm: inicial.atualizadoEm } : null);
  const [anexos, setAnexos] = useState<AnexoDetalhe[]>(inicial?.anexos ?? []);
  const [fila, setFila] = useState<File[]>([]);
  const [enviando, setEnviando] = useState<string[]>([]);
  const [rejeitados, setRejeitados] = useState<ArquivoRejeitado[]>([]);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [conflito, setConflito] = useState<Conflito>(null);
  const [ocupado, setOcupado] = useState<'rascunho' | 'envio' | null>(null);
  const [confirmandoEnvio, setConfirmandoEnvio] = useState(false);

  const travado = useRef(false); // trava síncrona: dois cliques no mesmo instante não passam (estado só muda no próximo render)
  const foco = useRef<string | null>(null);
  const alterado = assinatura(dados) !== salvo || fila.length > 0;
  const { destinoPendente, liberar, cancelar } = useAvisoSaida(alterado);

  useEffect(() => {
    if (!foco.current) return;
    document.getElementById(foco.current)?.focus();
    foco.current = null;
  });

  const fecharAviso = () => setAviso(null);
  const erroToast = (texto: string) => setAviso({ tipo: 'erro', texto });

  function irParaLogin() {
    liberar();
    router.push('/login?aviso=sessao-expirada');
  }

  // --- edição dos campos -----------------------------------------------------------------------------------
  function mudar(campo: 'titulo' | 'justificativa', valor: string) {
    setDados((d) => ({ ...d, [campo]: valor }));
    if (erros[campo]) setErros((e) => ({ ...e, [campo]: undefined }));
  }

  function mudarItem(chave: string, campo: CampoItem, valor: string) {
    setDados((d) => ({ ...d, itens: d.itens.map((i) => (i.chave === chave ? { ...i, [campo]: valor } : i)) }));
    if (erros.itensCampos[chave]?.[campo]) {
      setErros((e) => ({ ...e, itensCampos: { ...e.itensCampos, [chave]: { ...e.itensCampos[chave], [campo]: undefined } } }));
    }
  }

  function adicionarItem() {
    const novo = itemVazio();
    foco.current = idCampoItem(novo.chave, 'descricao'); // o foco vai para a descrição do item novo
    setDados((d) => ({ ...d, itens: [...d.itens, novo] }));
    if (erros.itens) setErros((e) => ({ ...e, itens: undefined }));
  }

  function removerItem(chave: string) {
    const indice = dados.itens.findIndex((i) => i.chave === chave);
    const vizinho = dados.itens[indice + 1] ?? dados.itens[indice - 1];
    foco.current = vizinho ? idCampoItem(vizinho.chave, 'descricao') : 'adicionar-item';
    setDados((d) => ({ ...d, itens: d.itens.filter((i) => i.chave !== chave) }));
  }

  // --- anexos ----------------------------------------------------------------------------------------------
  async function subirArquivo(id: string, arquivo: File): Promise<boolean> {
    setEnviando((n) => [...n, arquivo.name]);
    const r = await enviarAnexo(id, arquivo);
    setEnviando((n) => n.filter((x) => x !== arquivo.name));
    if (r.ok) {
      setAnexos((a) => [...a, r.dados]);
      return true;
    }
    if (r.status === 401) irParaLogin();
    else setRejeitados((l) => [...l, { nome: arquivo.name, motivo: r.mensagem }]);
    return false;
  }

  async function escolherArquivos(arquivos: File[]) {
    const aceitos: File[] = [];
    const novos: ArquivoRejeitado[] = [];
    let ocupadas = anexos.length + fila.length + enviando.length;
    for (const a of arquivos) {
      const problema = problemaDoAnexo(a);
      if (problema) novos.push({ nome: a.name, motivo: problema });
      else if (ocupadas >= ANEXO_QUANTIDADE_MAXIMA) novos.push({ nome: a.name, motivo: MENSAGENS_ANEXO.limiteAtingido });
      else {
        aceitos.push(a);
        ocupadas += 1;
      }
    }
    if (novos.length) setRejeitados((l) => [...l, ...novos]);
    if (!sol) {
      setFila((f) => [...f, ...aceitos]); // ainda não há solicitação: seguem junto no primeiro salvamento
      return;
    }
    for (const a of aceitos) await subirArquivo(sol.id, a);
  }

  async function removerAnexoGravado(anexo: AnexoDetalhe) {
    if (!sol) return;
    const r = await removerAnexo(sol.id, anexo.id);
    if (r.ok) {
      setAnexos((a) => a.filter((x) => x.id !== anexo.id));
      setAviso({ tipo: 'sucesso', texto: 'Anexo removido.' });
    } else if (r.status === 401) irParaLogin();
    else erroToast(r.mensagem);
  }

  // --- salvar ----------------------------------------------------------------------------------------------
  function tratarFalha<T>(r: Extract<ResultadoChamada<T>, { ok: false }>, aposSalvar = false) {
    if (r.status === 401) return irParaLogin();
    if (r.status === 422 && r.detalhes?.length && !aposSalvar) {
      const e = errosDeDetalhes(r.detalhes, dadosParaSalvar(dados));
      setErros(e);
      foco.current = primeiroCampoInvalido(e, dados);
      return erroToast('Revise os campos destacados.');
    }
    if (r.status === 409) {
      setConflito(r.codigo === 'CONCORRENCIA' ? 'versao' : 'etapa');
      return;
    }
    erroToast(aposSalvar ? `As alterações foram salvas, mas não foi possível enviar: ${r.mensagem}` : r.mensagem);
  }

  async function salvar(enviar: boolean) {
    if (travado.current) return;
    const e = validar(dados, enviar ? 'envio' : 'rascunho');
    setErros(e);
    if (temErros(e)) {
      foco.current = primeiroCampoInvalido(e, dados); // o foco vai para o primeiro campo inválido
      erroToast('Revise os campos destacados.');
      return;
    }
    travado.current = true;
    setOcupado(enviar ? 'envio' : 'rascunho');
    setConflito(null);
    let navegando = false;
    try {
      const corpo = paraPayload(dados);
      const corpoApi = { ...corpo, itens: corpo.itens.map((i) => ({ ...i, valorUnitarioEstimado: String(i.valorUnitarioEstimado) })) };
      const criando = !sol;
      const r = sol ? await salvarRascunho(sol.id, { ...corpoApi, atualizadoEm: sol.atualizadoEm }) : await criarRascunho(corpoApi);
      if (!r.ok) return tratarFalha(r);

      const id = r.dados.id;
      setSol({ id, atualizadoEm: r.dados.atualizadoEm });
      const salvos = dadosParaSalvar(dados);
      setDados(salvos); // as linhas em branco não foram salvas: somem da tela também
      setSalvo(assinatura(salvos));

      // Arquivos escolhidos antes de existir a solicitação: sobem agora, um a um.
      if (fila.length > 0) {
        const restantes: File[] = [];
        for (const arquivo of fila) if (!(await subirArquivo(id, arquivo))) restantes.push(arquivo);
        setFila(restantes);
        if (restantes.length > 0) {
          erroToast('O rascunho foi salvo, mas alguns arquivos não foram enviados. Veja os avisos nos anexos.');
          return;
        }
      }

      if (enviar) {
        const s = await enviarParaAprovacao(id);
        if (!s.ok) return tratarFalha(s, true);
      }

      navegando = true;
      liberar();
      router.push(`/solicitacoes/${id}?aviso=${enviar ? 'enviada' : criando ? 'criada' : 'salva'}`);
    } finally {
      if (!navegando) {
        travado.current = false;
        setOcupado(null);
      }
    }
  }

  const titulo = inicial ? `Editar solicitação #${inicial.numero}` : 'Nova solicitação';
  const voltar = inicial ? { href: `/solicitacoes/${inicial.id}`, texto: 'Voltar para a solicitação' } : { href: '/solicitacoes', texto: 'Voltar para a lista' };

  return (
    <div className="space-y-4">
      <Link href={voltar.href} className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-destaque hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {voltar.texto}
      </Link>

      <form
        noValidate
        aria-labelledby="titulo-pagina"
        onSubmit={(ev) => {
          ev.preventDefault();
          void salvar(false);
        }}
        className="space-y-6 pb-28 lg:pb-0"
      >
        <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight">
          {titulo}
        </h1>

        {conflito && (
          <div role="alert" className="flex items-start gap-3 rounded-lg border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
            <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div className="space-y-2">
              <p className="font-semibold">
                {conflito === 'versao' ? 'Esta solicitação foi alterada por outra pessoa ou em outra aba.' : 'Esta solicitação não está mais em rascunho (ela foi enviada ou alterada em outra aba).'}
              </p>
              <p>O que você digitou continua na tela, mas não foi salvo. Copie o que precisar antes de recarregar.</p>
              <div className="flex flex-wrap gap-2">
                {conflito === 'versao' ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-10"
                    onClick={() => {
                      liberar();
                      window.location.reload();
                    }}
                  >
                    Recarregar a versão atual
                  </Button>
                ) : (
                  <Link href={`/solicitacoes/${sol?.id ?? inicial?.id ?? ''}`} className="inline-flex min-h-10 items-center rounded-md border bg-background px-3 font-medium hover:bg-muted">
                    Ver a solicitação
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}

        <section aria-labelledby="titulo-dados" className="space-y-4">
          <h2 id="titulo-dados" className="text-base font-semibold">
            Dados gerais
          </h2>
          <CampoTexto
            id="campo-titulo"
            rotulo="Título"
            valor={dados.titulo}
            aoMudar={(v) => mudar('titulo', v)}
            erro={erros.titulo}
            max={LIMITES.tituloMax}
            dica={`De ${LIMITES.tituloMin} a ${LIMITES.tituloMax} caracteres.`}
            autoComplete="off"
          />
          <CampoTexto
            id="campo-justificativa"
            rotulo="Justificativa"
            valor={dados.justificativa}
            aoMudar={(v) => mudar('justificativa', v)}
            erro={erros.justificativa}
            max={LIMITES.justificativaMax}
            multilinha
            dica={`Explique a necessidade da compra (de ${LIMITES.justificativaMin} a ${LIMITES.justificativaMax} caracteres).`}
          />
        </section>

        <ItensFormulario dados={dados} erros={erros} aoMudarItem={mudarItem} aoAdicionar={adicionarItem} aoRemover={removerItem} />

        <AnexosFormulario
          anexos={anexos}
          solicitacaoId={sol?.id ?? null}
          fila={fila}
          enviando={enviando}
          rejeitados={rejeitados}
          aoEscolher={(a) => void escolherArquivos(a)}
          aoRemoverDaFila={(i) => setFila((f) => f.filter((_, k) => k !== i))}
          aoRemoverAnexo={removerAnexoGravado}
          aoDispensarRejeitado={(i) => setRejeitados((l) => l.filter((_, k) => k !== i))}
        />

        <div
          role="group"
          aria-label="Salvar solicitação"
          className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t bg-background/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:static lg:justify-end lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none"
        >
          <Button type="submit" variant="outline" disabled={ocupado !== null} className="min-h-11 flex-1 lg:flex-none">
            {ocupado === 'rascunho' && <Loader2 className="animate-spin" aria-hidden="true" />}
            {ocupado === 'rascunho' ? 'Salvando…' : 'Salvar rascunho'}
          </Button>
          <Button
            type="button"
            disabled={ocupado !== null}
            className="min-h-11 flex-1 lg:flex-none"
            onClick={() => {
              const e = validar(dados, 'envio');
              setErros(e);
              if (temErros(e)) {
                foco.current = primeiroCampoInvalido(e, dados);
                erroToast('Revise os campos destacados.');
                return;
              }
              setConfirmandoEnvio(true);
            }}
          >
            {ocupado === 'envio' && <Loader2 className="animate-spin" aria-hidden="true" />}
            {ocupado === 'envio' ? 'Enviando…' : 'Salvar e enviar para aprovação'}
          </Button>
        </div>
      </form>

      <AvisoFlutuante aviso={aviso} aoFechar={fecharAviso} />

      <AlertDialog open={confirmandoEnvio} onOpenChange={(aberto) => { if (!aberto && !ocupado) setConfirmandoEnvio(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar para aprovação?</AlertDialogTitle>
            <AlertDialogDescription>
              As alterações serão salvas e a solicitação seguirá para o gestor do seu departamento. Depois de enviada, você não poderá editá-la, a menos que ela seja devolvida.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={ocupado !== null}>Voltar</AlertDialogCancel>
            <Button
              type="button"
              disabled={ocupado !== null}
              onClick={async () => {
                await salvar(true);
                setConfirmandoEnvio(false);
              }}
            >
              {ocupado === 'envio' && <Loader2 className="animate-spin" aria-hidden="true" />}
              {ocupado === 'envio' ? 'Enviando…' : 'Sim, enviar'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={destinoPendente !== null} onOpenChange={(aberto) => { if (!aberto) cancelar(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar as alterações?</AlertDialogTitle>
            <AlertDialogDescription>Você tem alterações que ainda não foram salvas. Se sair agora, elas serão perdidas.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                const destino = destinoPendente;
                liberar();
                cancelar();
                if (destino) router.push(destino);
              }}
            >
              Sair sem salvar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
