import Link from 'next/link';
import { EtapaComRotulo } from '@/components/etapa-com-rotulo';
import { PrazoSolicitacao } from '@/components/prazo-solicitacao';
import { ValorSolicitacao } from '@/components/valor-solicitacao';
import type { SolicitacaoListagem } from '@/lib/api/tipos';
import { formatarData } from '@/lib/formatacao';

/** No celular a tabela vira lista de cartões (sem rolagem lateral). */
export function CardsSolicitacoes({ linhas, agora }: { linhas: SolicitacaoListagem[]; agora: Date }) {
  return (
    <ul aria-label="Solicitações" className="space-y-3 md:hidden">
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
              <EtapaComRotulo etapa={s.etapaAtual} devolvida={s.devolvida} className="shrink-0 justify-end" />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Solicitante</dt>
                <dd>{s.solicitante.nome}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Departamento</dt>
                <dd>{s.departamento.nome}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Valor</dt>
                <dd>
                  <ValorSolicitacao valorCotado={s.valorCotado} valorEstimado={s.valorEstimado} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Prazo</dt>
                <dd>
                  <PrazoSolicitacao etapa={s.etapaAtual} prazo={s.prazoEtapaAtual} agora={agora} />
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">Criada em</dt>
                <dd>
                  <time dateTime={s.criadoEm}>{formatarData(s.criadoEm)}</time>
                </dd>
              </div>
            </dl>
          </Link>
        </li>
      ))}
    </ul>
  );
}
