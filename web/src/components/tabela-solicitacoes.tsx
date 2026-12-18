import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import Link from 'next/link';
import { EtapaComRotulo } from '@/components/etapa-com-rotulo';
import { LinhaClicavel } from '@/components/linha-clicavel';
import { PrazoSolicitacao } from '@/components/prazo-solicitacao';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ValorSolicitacao } from '@/components/valor-solicitacao';
import type { SolicitacaoListagem } from '@/lib/api/tipos';
import { formatarData } from '@/lib/formatacao';
import { paraQuery, proximaOrdem, type CampoOrdenacao, type EstadoLista } from '@/lib/filtros-lista';

interface Props {
  linhas: SolicitacaoListagem[];
  estado: EstadoLista;
  total: number;
  agora: Date;
}

const ROTULO_CAMPO: Record<CampoOrdenacao, string> = {
  numero: 'número',
  prazoEtapaAtual: 'prazo',
  valorTotal: 'valor',
  criadoEm: 'data de criação',
};

function CabecalhoOrdenavel({ campo, rotulo, estado, dica }: { campo: CampoOrdenacao; rotulo: string; estado: EstadoLista; dica?: string }) {
  const ativo = estado.ordenarPor === campo;
  const ordemAtual = ativo ? estado.ordem : null;
  const href = `/solicitacoes?${paraQuery(estado, { ordenarPor: campo, ordem: proximaOrdem(estado, campo), pagina: 1 })}`;
  const Icone = !ativo ? ArrowUpDown : ordemAtual === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead aria-sort={!ativo ? 'none' : ordemAtual === 'asc' ? 'ascending' : 'descending'}>
      <Link
        href={href}
        className="-mx-2 inline-flex min-h-9 items-center gap-1 rounded px-2 font-medium hover:bg-accent hover:text-accent-foreground"
      >
        {rotulo}
        <Icone className="size-3.5" aria-hidden="true" />
        <span className="sr-only">
          {dica ? `${dica}. ` : ''}Ordenar por {ROTULO_CAMPO[campo]}
        </span>
      </Link>
    </TableHead>
  );
}

/** Tabela para telas médias e grandes (no celular a lista aparece como cartões). */
export function TabelaSolicitacoes({ linhas, estado, total, agora }: Props) {
  return (
    <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
      <Table>
        <TableCaption className="sr-only">
          Solicitações de compra: {total} {total === 1 ? 'resultado' : 'resultados'}, ordenadas por {ROTULO_CAMPO[estado.ordenarPor]} em
          ordem {estado.ordem === 'asc' ? 'crescente' : 'decrescente'}. Use os cabeçalhos com link para mudar a ordenação.
        </TableCaption>
        <TableHeader>
          <TableRow>
            <CabecalhoOrdenavel campo="numero" rotulo="Nº" estado={estado} />
            <TableHead>Título</TableHead>
            <TableHead>Solicitante</TableHead>
            <TableHead>Departamento</TableHead>
            <TableHead>Etapa</TableHead>
            <CabecalhoOrdenavel campo="valorTotal" rotulo="Valor" estado={estado} dica="Ordena pelo valor exibido: cotado, senão estimado" />
            <CabecalhoOrdenavel campo="prazoEtapaAtual" rotulo="Prazo" estado={estado} />
            <CabecalhoOrdenavel campo="criadoEm" rotulo="Criada em" estado={estado} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((s) => (
            <LinhaClicavel key={s.id} href={`/solicitacoes/${s.id}`}>
              <TableCell className="font-medium tabular-nums">{s.numero}</TableCell>
              <TableCell className="max-w-72">
                <Link href={`/solicitacoes/${s.id}`} className="font-medium text-destaque underline-offset-4 hover:underline">
                  {s.titulo}
                </Link>
              </TableCell>
              <TableCell>{s.solicitante.nome}</TableCell>
              <TableCell>{s.departamento.nome}</TableCell>
              <TableCell>
                <EtapaComRotulo etapa={s.etapaAtual} devolvida={s.devolvida} />
              </TableCell>
              <TableCell>
                <ValorSolicitacao valorCotado={s.valorCotado} valorEstimado={s.valorEstimado} />
              </TableCell>
              <TableCell>
                <PrazoSolicitacao etapa={s.etapaAtual} prazo={s.prazoEtapaAtual} agora={agora} />
              </TableCell>
              <TableCell>
                <time dateTime={s.criadoEm}>{formatarData(s.criadoEm)}</time>
              </TableCell>
            </LinhaClicavel>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
