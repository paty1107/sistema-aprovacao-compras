import { redirect } from 'next/navigation';
import { ErroLista } from '@/components/estados-lista';
import { CardsIndicadores } from '@/components/painel/cards-indicadores';
import { GraficoBarras, type DadoGrafico } from '@/components/painel/grafico-barras';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import { buscarPainel } from '@/lib/api/painel';
import { clienteDoServidor, DESTINO_SESSAO_EXPIRADA } from '@/lib/api/servidor';
import type { PainelMetricas } from '@/lib/api/tipos';
import { ehEtapa, ROTULO_ETAPA } from '@/lib/etapas';
import { etapasComTotal, linkLista, rotuloMes, somar, type PeriodoPainel } from '@/lib/painel';

interface Props {
  periodo: PeriodoPainel;
  /** Injetável para teste; o padrão consulta a API com o token do cookie. */
  carregar?: (periodo: PeriodoPainel) => Promise<PainelMetricas>;
}

async function carregarDaApi(periodo: PeriodoPainel) {
  return buscarPainel(await clienteDoServidor(), periodo);
}

const TITULO_ERRO = 'Não foi possível carregar o painel';

/** Dados de cada gráfico, prontos (e com o link de drill-down de cada barra). Exportado para teste. */
export function dadosDosGraficos(m: PainelMetricas, periodo: PeriodoPainel) {
  const porEtapa: DadoGrafico[] = etapasComTotal(m.totalPorEtapa).map((e) => ({
    rotulo: ROTULO_ETAPA[e.etapa], valor: e.total, href: linkLista(periodo, { etapa: [e.etapa] }),
  }));
  const atrasadas: DadoGrafico[] = m.atrasadasPorEtapa
    .filter((e) => ehEtapa(e.etapa) && e.total > 0)
    .map((e) => ({ rotulo: ROTULO_ETAPA[e.etapa as keyof typeof ROTULO_ETAPA], valor: e.total, href: linkLista(periodo, { etapa: [e.etapa as 'COTACAO'], atrasadas: true }) }));
  // Sem link: a lista filtra pela data de CRIAÇÃO e este gráfico agrupa pelo mês de CONCLUSÃO; um link mostraria outro conjunto.
  const porMes: DadoGrafico[] = m.valorAprovadoUltimosMeses.map((x) => ({ rotulo: rotuloMes(x.mes).curto, rotuloCompleto: rotuloMes(x.mes).longo, valor: x.total }));
  const departamentos: DadoGrafico[] = m.topDepartamentos.map((d) => ({
    rotulo: d.nome, valor: d.total, href: linkLista(periodo, { departamentoId: d.id, etapa: ['CONCLUIDA'] }),
  }));
  return { porEtapa, atrasadas, porMes, departamentos };
}

/** Server Component: busca no servidor (agregações no banco, visibilidade por perfil na API) e decide o estado da tela. */
export async function PainelConteudo({ periodo, carregar = carregarDaApi }: Props) {
  let metricas: PainelMetricas;
  try {
    metricas = await carregar(periodo);
  } catch (erro) {
    if (erro instanceof SessaoExpiradaError) redirect(DESTINO_SESSAO_EXPIRADA);
    if (erro instanceof ErroDeRedeError) return <ErroLista titulo={TITULO_ERRO} mensagem="O servidor não respondeu. Verifique sua conexão e tente novamente." />;
    if (erro instanceof ApiError && erro.status === 422) return <ErroLista titulo={TITULO_ERRO} mensagem="O período informado é inválido. Escolha outro período." />;
    return <ErroLista titulo={TITULO_ERRO} mensagem="Ocorreu um erro inesperado. Tente novamente em instantes." />;
  }

  if (somar(metricas.totalPorEtapa) === 0) {
    return (
      <div role="status" className="rounded-lg border border-dashed bg-card p-8 text-center">
        <h2 className="text-lg font-semibold">Nenhuma solicitação neste período</h2>
        <p className="mt-1 text-sm text-muted-foreground">Não há solicitações criadas entre as datas escolhidas. Experimente um período maior, como “Últimos 90 dias” ou “Este ano”.</p>
      </div>
    );
  }

  const g = dadosDosGraficos(metricas, periodo);
  return (
    <div className="space-y-5">
      <CardsIndicadores metricas={metricas} periodo={periodo} />
      <section aria-labelledby="titulo-graficos" className="space-y-5">
        <h2 id="titulo-graficos" className="sr-only">
          Gráficos
        </h2>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <GraficoBarras
            titulo="Solicitações por etapa" descricao="Quantas solicitações criadas no período estão em cada etapa do fluxo."
            dados={g.porEtapa} formato="inteiro" rotuloCategoria="Etapa" rotuloValor="Solicitações" orientacao="horizontal" cor="principal"
            vazio="Nenhuma solicitação no período."
          />
          <GraficoBarras
            titulo="Atrasadas por etapa" descricao="Solicitações com o prazo da etapa vencido, em cada etapa."
            dados={g.atrasadas} formato="inteiro" rotuloCategoria="Etapa" rotuloValor="Atrasadas" orientacao="horizontal" cor="atraso"
            vazio="Nenhuma solicitação atrasada no período. Tudo dentro do prazo."
          />
          <GraficoBarras
            titulo="Valor aprovado por mês" descricao="Soma das cotações selecionadas das solicitações concluídas, por mês de conclusão, nos últimos 6 meses (não depende do período escolhido)."
            dados={g.porMes} formato="moeda" rotuloCategoria="Mês" rotuloValor="Valor aprovado" orientacao="vertical" cor="principal"
            vazio="Nenhuma solicitação aprovada nos últimos 6 meses."
          />
          <GraficoBarras
            titulo="Top 5 departamentos por valor aprovado" descricao="Departamentos com maior valor aprovado entre as solicitações criadas no período."
            dados={g.departamentos} formato="moeda" rotuloCategoria="Departamento" rotuloValor="Valor aprovado" orientacao="horizontal" cor="principal"
            vazio="Nenhuma solicitação concluída no período."
          />
        </div>
      </section>
    </div>
  );
}
