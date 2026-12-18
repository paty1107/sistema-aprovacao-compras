import { CircleCheck, Download, FileText } from 'lucide-react';
import { BadgeEtapa } from '@/components/badge-etapa';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';
import { ROTULO_ETAPA } from '@/lib/etapas';
import { formatarData, formatarDataHora, formatarMoeda, formatarTamanho } from '@/lib/formatacao';

function Secao({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border bg-card p-4 sm:p-5">
      <h2 id={id} className="text-base font-semibold">
        {titulo}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function DadosGerais({ sol }: { sol: SolicitacaoDetalhe }) {
  return (
    <Secao id="sec-dados" titulo="Dados gerais">
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Solicitante</dt>
          <dd>{sol.solicitante.nome}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Departamento</dt>
          <dd>{sol.departamento.nome}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Criada em</dt>
          <dd>
            <time dateTime={sol.criadoEm}>{formatarDataHora(sol.criadoEm)}</time>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Última atualização</dt>
          <dd>
            <time dateTime={sol.atualizadoEm}>{formatarDataHora(sol.atualizadoEm)}</time>
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted-foreground">Justificativa</dt>
          <dd className="whitespace-pre-wrap break-words">{sol.justificativa}</dd>
        </div>
      </dl>
    </Secao>
  );
}

export function Itens({ sol }: { sol: SolicitacaoDetalhe }) {
  const linhas = sol.itens.map((i) => ({ ...i, unitario: Number(i.valorUnitarioEstimado), subtotal: Number(i.valorUnitarioEstimado) * i.quantidade }));
  const total = linhas.reduce((acc, l) => acc + l.subtotal, 0);
  return (
    <Secao id="sec-itens" titulo="Itens">
      {/* Celular: cada item é um bloco (descrição em cima; quantidade, valor e subtotal embaixo). */}
      <div className="sm:hidden">
        <ul aria-label="Itens da solicitação" className="space-y-3">
          {linhas.map((l) => (
            <li key={l.id} className="rounded-md border p-3">
              <p className="font-medium break-words">{l.descricao}</p>
              <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Qtd.</dt>
                  <dd className="tabular-nums">{l.quantidade}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Valor unit.</dt>
                  <dd className="tabular-nums">{formatarMoeda(l.unitario)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Subtotal</dt>
                  <dd className="font-medium tabular-nums">{formatarMoeda(l.subtotal)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm font-semibold">
          <span>Total estimado</span>
          <span className="tabular-nums">{formatarMoeda(total)}</span>
        </p>
      </div>

      {/* Telas maiores: tabela */}
      <div className="hidden sm:block">
        <Table>
          <TableCaption className="sr-only">Itens da solicitação, com subtotal por item e total estimado</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Descrição</TableHead>
              <TableHead className="text-right">Qtd.</TableHead>
              <TableHead className="text-right">Valor unit.</TableHead>
              <TableHead className="text-right">Subtotal</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="max-w-56 break-words whitespace-normal">{l.descricao}</TableCell>
                <TableCell className="text-right tabular-nums">{l.quantidade}</TableCell>
                <TableCell className="text-right tabular-nums">{formatarMoeda(l.unitario)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatarMoeda(l.subtotal)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={3} className="text-right font-medium">
                Total estimado
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{formatarMoeda(total)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </Secao>
  );
}

/** Texto para "sem cotações", conforme o ponto do fluxo em que a solicitação está. */
export function textoSemCotacoes(sol: Pick<SolicitacaoDetalhe, 'etapaAtual' | 'historico'>): string {
  if (sol.historico.some((h) => h.etapaDestino === 'COTACAO')) return 'Nenhuma cotação registrada.';
  if (sol.etapaAtual === 'RASCUNHO' || sol.etapaAtual === 'APROVACAO_GESTOR') {
    return 'As cotações são registradas por Compras após a aprovação do gestor.';
  }
  return 'Esta solicitação foi encerrada antes da etapa de cotação.';
}

export function Cotacoes({ sol }: { sol: SolicitacaoDetalhe }) {
  return (
    <Secao id="sec-cotacoes" titulo="Cotações">
      {sol.cotacoes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{textoSemCotacoes(sol)}</p>
      ) : (
        <ul className="space-y-3">
          {sol.cotacoes.map((c) => (
            <li
              key={c.id}
              className={c.selecionada ? 'rounded-md border-2 border-destaque bg-destaque/5 p-3' : 'rounded-md border p-3'}
              aria-label={c.selecionada ? `${c.fornecedor} (cotação selecionada)` : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium break-words">{c.fornecedor}</p>
                {c.selecionada && (
                  <Badge className="gap-1 bg-destaque text-destaque-foreground">
                    <CircleCheck className="size-3" aria-hidden="true" />
                    Selecionada
                  </Badge>
                )}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Valor total</dt>
                  <dd className="font-semibold tabular-nums">{formatarMoeda(Number(c.valorTotal))}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Prazo de entrega</dt>
                  <dd>
                    {c.prazoEntregaDias} {c.prazoEntregaDias === 1 ? 'dia' : 'dias'}
                  </dd>
                </div>
                {c.observacao && (
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Observação</dt>
                    <dd className="break-words">{c.observacao}</dd>
                  </div>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </Secao>
  );
}

export function Anexos({ sol }: { sol: SolicitacaoDetalhe }) {
  return (
    <Secao id="sec-anexos" titulo="Anexos">
      {sol.anexos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum anexo.</p>
      ) : (
        <ul className="divide-y">
          {sol.anexos.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block break-words font-medium">{a.nomeOriginal}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatarTamanho(a.tamanhoBytes)} · {formatarData(a.criadoEm)}
                  </span>
                </span>
              </span>
              <a
                href={`/api/solicitacoes/${sol.id}/anexos/${a.id}`}
                download
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md px-2 font-medium text-destaque hover:underline"
              >
                <Download className="size-4" aria-hidden="true" />
                Baixar{' '}
                <span className="sr-only">{a.nomeOriginal}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Secao>
  );
}

export function LinhaDoTempo({ sol }: { sol: SolicitacaoDetalhe }) {
  return (
    <Secao id="sec-historico" titulo="Histórico">
      <ol className="relative space-y-4 border-l pl-5">
        {sol.historico.map((h, i) => {
          // Reprovações antigas guardavam o motivo só na solicitação; usa-o na última entrada REPROVADA.
          const ehUltima = i === sol.historico.length - 1;
          const comentario = h.comentario ?? (h.etapaDestino === 'REPROVADA' && ehUltima ? sol.motivoReprovacao : null);
          return (
            <li key={h.id} className="relative">
              <span className="absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full border-2 border-background bg-destaque" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {h.etapaOrigem === null ? (
                  <span className="font-medium">Solicitação criada</span>
                ) : (
                  <>
                    <span className="sr-only">De {ROTULO_ETAPA[h.etapaOrigem]} para</span>
                    <span aria-hidden="true" className="text-muted-foreground">
                      {ROTULO_ETAPA[h.etapaOrigem]} →
                    </span>
                  </>
                )}
                <BadgeEtapa etapa={h.etapaDestino} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {h.usuario.nome} · <time dateTime={h.criadoEm}>{formatarDataHora(h.criadoEm)}</time>
              </p>
              {comentario && <p className="mt-1 rounded-md bg-muted px-3 py-2 text-sm break-words whitespace-pre-wrap">{comentario}</p>}
            </li>
          );
        })}
      </ol>
    </Secao>
  );
}
