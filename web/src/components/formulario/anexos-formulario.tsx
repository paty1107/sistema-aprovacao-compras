'use client';

import { Download, FileText, Loader2, Paperclip, Trash2, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import type { AnexoDetalhe } from '@/lib/api/tipos';
import { MENSAGENS_ANEXO } from '@/lib/formulario';
import { formatarTamanho } from '@/lib/formatacao';
import { cn } from '@/lib/utils';

export interface ArquivoRejeitado {
  nome: string;
  motivo: string;
}

interface Props {
  /** Anexos já gravados (têm download e remoção). */
  anexos: AnexoDetalhe[];
  /** Id da solicitação, quando ela já existe (necessário para o link de download). */
  solicitacaoId: string | null;
  /** Arquivos escolhidos antes do primeiro salvamento: seguem junto quando o rascunho for criado. */
  fila: File[];
  /** Nomes em envio agora. */
  enviando: string[];
  rejeitados: ArquivoRejeitado[];
  aoEscolher: (arquivos: File[]) => void;
  aoRemoverDaFila: (indice: number) => void;
  aoRemoverAnexo: (anexo: AnexoDetalhe) => Promise<void>;
  aoDispensarRejeitado: (indice: number) => void;
}

/**
 * Anexos: botão ou arrastar e soltar, lista com download e remoção. Aviso de tipo e tamanho ANTES do envio
 * (só uma checagem rápida: a API confere o tipo pelo conteúdo do arquivo e continua sendo a autoridade).
 */
export function AnexosFormulario({ anexos, solicitacaoId, fila, enviando, rejeitados, aoEscolher, aoRemoverDaFila, aoRemoverAnexo, aoDispensarRejeitado }: Props) {
  const idInput = useId();
  const input = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const [paraRemover, setParaRemover] = useState<AnexoDetalhe | null>(null);
  const [removendo, setRemovendo] = useState(false);

  function escolher(lista: FileList | null) {
    if (lista && lista.length > 0) aoEscolher(Array.from(lista));
    if (input.current) input.current.value = ''; // permite escolher o mesmo arquivo de novo
  }

  async function confirmarRemocao() {
    if (!paraRemover || removendo) return;
    setRemovendo(true);
    await aoRemoverAnexo(paraRemover);
    setRemovendo(false);
    setParaRemover(null);
  }

  return (
    <section aria-labelledby="titulo-anexos" className="space-y-3">
      <h2 id="titulo-anexos" className="text-base font-semibold">
        Anexos
      </h2>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          escolher(e.dataTransfer.files);
        }}
        data-testid="area-anexos"
        className={cn('flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-5 text-center text-sm transition-colors', arrastando && 'border-destaque bg-muted')}
      >
        <Paperclip className="size-5 text-muted-foreground" aria-hidden="true" />
        <p>
          Arraste arquivos para cá ou{' '}
          <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => input.current?.click()}>
            Selecionar arquivos
          </Button>
        </p>
        <input
          ref={input}
          id={idInput}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.xlsx"
          className="sr-only"
          tabIndex={-1}
          aria-label="Selecionar arquivos para anexar"
          onChange={(e) => escolher(e.target.files)}
        />
        <p className="text-xs text-muted-foreground">{MENSAGENS_ANEXO.aviso}</p>
        {!solicitacaoId && <p className="text-xs text-muted-foreground">Os arquivos escolhidos são enviados quando você salvar o rascunho.</p>}
      </div>

      {rejeitados.length > 0 && (
        <ul className="space-y-1" aria-label="Arquivos não enviados">
          {rejeitados.map((r, i) => (
            <li key={`${r.nome}-${i}`} className="flex items-start justify-between gap-2 rounded-md border border-destructive/40 bg-red-50 p-2 text-sm text-red-950">
              <span>
                <strong className="break-all">{r.nome}</strong>: {r.motivo}
              </span>
              <button type="button" onClick={() => aoDispensarRejeitado(i)} className="-m-1 shrink-0 rounded p-2 hover:bg-black/10" aria-label={`Dispensar aviso sobre ${r.nome}`}>
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {(anexos.length > 0 || fila.length > 0 || enviando.length > 0) && (
        <ul className="divide-y rounded-md border" aria-label="Anexos da solicitação">
          {anexos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="break-all">{a.nomeOriginal}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatarTamanho(a.tamanhoBytes)}</span>
              </span>
              <span className="flex gap-1">
                {solicitacaoId && (
                  <a
                    href={`/api/solicitacoes/${solicitacaoId}/anexos/${a.id}`}
                    download
                    className="inline-flex min-h-10 items-center gap-1 rounded-md px-2 font-medium text-destaque hover:underline"
                  >
                    <Download className="size-4" aria-hidden="true" />
                    Baixar{' '}<span className="sr-only">{a.nomeOriginal}</span>
                  </a>
                )}
                <Button type="button" variant="ghost" size="sm" className="min-h-10 text-destructive hover:text-destructive" onClick={() => setParaRemover(a)}>
                  <Trash2 className="size-4" aria-hidden="true" />
                  Remover{' '}<span className="sr-only">{a.nomeOriginal}</span>
                </Button>
              </span>
            </li>
          ))}
          {enviando.map((nome) => (
            <li key={`env-${nome}`} className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span className="break-all">{nome}</span> — enviando…
            </li>
          ))}
          {fila.map((f, i) => (
            <li key={`fila-${f.name}-${i}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="break-all">{f.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatarTamanho(f.size)} · será enviado ao salvar</span>
              </span>
              <Button type="button" variant="ghost" size="sm" className="min-h-10 text-destructive hover:text-destructive" onClick={() => aoRemoverDaFila(i)}>
                <Trash2 className="size-4" aria-hidden="true" />
                Remover{' '}<span className="sr-only">{f.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={paraRemover !== null} onOpenChange={(aberto) => { if (!aberto && !removendo) setParaRemover(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover este anexo?</AlertDialogTitle>
            <AlertDialogDescription>
              O arquivo <strong className="break-all">{paraRemover?.nomeOriginal}</strong> será apagado da solicitação.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removendo}>Voltar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={removendo} onClick={() => void confirmarRemocao()}>
              {removendo && <Loader2 className="animate-spin" aria-hidden="true" />}
              {removendo ? 'Removendo…' : 'Sim, remover'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
