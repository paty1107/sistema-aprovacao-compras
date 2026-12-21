import { CircleCheck, CircleDashed } from 'lucide-react';
import Link from 'next/link';
import { PrazoSolicitacao } from '@/components/prazo-solicitacao';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SolicitacaoListagem } from '@/lib/api/tipos';
import { estaAtrasada } from '@/lib/etapas';
import { formatarMoeda } from '@/lib/formatacao';

interface Props {
  linhas: SolicitacaoListagem[];
  agora: Date;
}

function SeloSelecao({ selecionada }: { selecionada: boolean }) {
  return selecionada ? (
    <Badge className="gap-1 bg-destaque text-destaque-foreground">
      <CircleCheck className="size-3" aria-hidden="true" />
      Selecionada
    </Badge>
  ) : (
    <Badge variant="outline" className="gap-1 text-muted-foreground">
      <CircleDashed className="size-3" aria-hidden="true" />
      Pendente
    </Badge>
  );
}

const textoQuantidade = (n: number) => `${n} ${n === 1 ? 'cotação' : 'cotações'}`;

/**
 * Fila de trabalho de COMPRAS: solicitações em COTAÇÃO, as de prazo mais curto primeiro (a API ordena).
 * Tabela em telas médias e grandes; cartões no celular. Clicar abre o detalhe, onde as cotações são gerenciadas.
 */
export function ListaCotacoesPendentes({ linhas, agora }: Props) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
        <Table>
          <TableCaption className="sr-only">
            Solicitações em cotação, ordenadas por prazo: as mais urgentes primeiro. Abra uma solicitação para registrar as cotações.
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Título</TableHead>
              <TableHead>Departamento</TableHead>
              <TableHead className="text-right">Valor estimado</TableHead>
              <TableHead className="text-right">Cotações</TableHead>
              <TableHead>Vencedora</TableHead>
              <TableHead>Prazo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((s) => (
              <TableRow key={s.id} className={estaAtrasada(s.etapaAtual, s.prazoEtapaAtual, agora) ? 'bg-red-50/60' : undefined}>
                <TableCell className="tabular-nums">{s.numero}</TableCell>
                <TableCell className="max-w-80 font-medium break-words whitespace-normal">
                  <Link href={`/solicitacoes/${s.id}`} className="hover:underline focus-visible:underline">
                    {s.titulo}
                    <span className="sr-only"> (abrir solicitação {s.numero})</span>
                  </Link>
                </TableCell>
                <TableCell>{s.departamento.nome}</TableCell>
                <TableCell className="text-right tabular-nums">{formatarMoeda(s.valorEstimado)}</TableCell>
                <TableCell className="text-right tabular-nums">{s._count.cotacoes}</TableCell>
                <TableCell>
                  <SeloSelecao selecionada={s.valorCotado !== null} />
                </TableCell>
                <TableCell>
                  <PrazoSolicitacao etapa={s.etapaAtual} prazo={s.prazoEtapaAtual} agora={agora} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul aria-label="Solicitações em cotação" className="space-y-3 md:hidden">
        {linhas.map((s) => (
          <li key={s.id}>
            <Link
              href={`/solicitacoes/${s.id}`}
              className="block rounded-lg border bg-card p-4 shadow-xs transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 font-medium break-words">
                  <span className="tabular-nums text-muted-foreground">#{s.numero}</span> {s.titulo}
                </p>
                <SeloSelecao selecionada={s.valorCotado !== null} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Departamento</dt>
                  <dd>{s.departamento.nome}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Valor estimado</dt>
                  <dd className="tabular-nums">{formatarMoeda(s.valorEstimado)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Cotações</dt>
                  <dd>{textoQuantidade(s._count.cotacoes)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Prazo</dt>
                  <dd>
                    <PrazoSolicitacao etapa={s.etapaAtual} prazo={s.prazoEtapaAtual} agora={agora} />
                  </dd>
                </div>
              </dl>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
