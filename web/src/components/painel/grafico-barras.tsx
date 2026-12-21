'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatarInteiro, formatarReais } from '@/lib/painel';

/**
 * Paleta de Okabe-Ito (distinguível por quem tem daltonismo): azul para contagens e valores, laranja-avermelhado para
 * atrasos. A cor NUNCA é a única informação: toda barra tem o valor escrito e o nome da categoria no eixo, e os
 * mesmos números estão na tabela ("Ver como tabela").
 */
export const CORES_GRAFICO = { principal: '#0072B2', atraso: '#D55E00' } as const;

export interface DadoGrafico {
  /** Nome curto da categoria (eixo). */
  rotulo: string;
  /** Nome completo (tabela e leitor de tela); padrão: o próprio rótulo. */
  rotuloCompleto?: string;
  valor: number;
  /** Lista aberta ao clicar na barra ou no link da tabela. */
  href?: string;
}

interface Props {
  titulo: string;
  /** Descrição curta: o que o gráfico mostra e como ler. Vira também o nome acessível do gráfico. */
  descricao: string;
  dados: DadoGrafico[];
  formato: 'inteiro' | 'moeda';
  /** Cabeçalho da coluna de valores na tabela (ex.: "Solicitações", "Valor aprovado"). */
  rotuloValor: string;
  rotuloCategoria: string;
  orientacao: 'horizontal' | 'vertical';
  cor: keyof typeof CORES_GRAFICO;
  /** Mensagem quando não há nada para mostrar (em vez de um gráfico vazio). */
  vazio: string;
}

const formatar = (formato: 'inteiro' | 'moeda', v: number) => (formato === 'moeda' ? formatarReais(v) : formatarInteiro(v));

/**
 * Rótulo escrito na barra: o espaço do "R$ 21.800,00" vira espaço SEM QUEBRA, senão o SVG quebra o texto em duas
 * linhas quando a barra é estreita ou longa. Só aqui; a tabela e o leitor de tela usam o texto normal.
 */
export const rotuloNaBarra = (formato: 'inteiro' | 'moeda', v: number) => formatar(formato, v).replace(/ /g, '\u00a0');

const LARGURA_CARACTERE = 7.5; // px, fonte de 12 px em negrito
/** Margem direita (barras horizontais): cabe o MAIOR rótulo, para o valor nunca ser cortado. */
export const margemDireita = (formato: 'inteiro' | 'moeda', valores: number[]) =>
  Math.ceil(Math.max(0, ...valores.map((v) => rotuloNaBarra(formato, v).length)) * LARGURA_CARACTERE) + 16;
/** Espessura máxima: com poucas categorias as barras não viram blocos enormes. */
export const ESPESSURA_MAXIMA_BARRA = 28;

export function GraficoBarras({ titulo, descricao, dados, formato, rotuloValor, rotuloCategoria, orientacao, cor, vazio }: Props) {
  const router = useRouter();
  const id = useId();
  const [tabela, setTabela] = useState(false);
  const semDados = dados.every((d) => d.valor === 0);
  const horizontal = orientacao === 'horizontal';
  // No celular a altura cresce com o número de barras: nada fica espremido.
  const altura = horizontal ? Math.max(120, dados.length * 40 + 24) : 260;
  const dadosGrafico = dados.map((d) => ({ ...d, nome: d.rotulo }));
  const comLinks = dados.some((d) => d.href);

  return (
    <section aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} className="rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${id}-t`} className="text-base font-semibold">
            {titulo}
          </h3>
          <p id={`${id}-d`} className="mt-1 text-sm text-muted-foreground">
            {descricao}
            {comLinks && !semDados ? ' Clique numa barra para abrir a lista; pelo teclado, use a tabela.' : ''}
          </p>
        </div>
        {!semDados && (
          <Button type="button" variant="outline" size="sm" className="min-h-10" aria-pressed={tabela} aria-controls={`${id}-c`} onClick={() => setTabela((t) => !t)}>
            {tabela ? 'Ver como gráfico' : 'Ver como tabela'}
          </Button>
        )}
      </div>

      <div id={`${id}-c`} className="mt-4">
        {semDados ? (
          <p role="status" className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            {vazio}
          </p>
        ) : tabela ? (
          <div className="overflow-x-auto">
            <Table>
              <TableCaption className="sr-only">{`${titulo}. ${descricao}`}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{rotuloCategoria}</TableHead>
                  <TableHead className="text-right">{rotuloValor}</TableHead>
                  {comLinks && (
                    <TableHead>
                      <span className="sr-only">Abrir lista</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {dados.map((d) => (
                  <TableRow key={d.rotuloCompleto ?? d.rotulo}>
                    <TableCell className="whitespace-normal">{d.rotuloCompleto ?? d.rotulo}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatar(formato, d.valor)}</TableCell>
                    {comLinks && (
                      <TableCell>
                        {d.href && d.valor > 0 ? (
                          <Link href={d.href} className="text-sm font-medium text-destaque hover:underline">
                            Ver solicitações{' '}
                            <span className="sr-only">de {d.rotuloCompleto ?? d.rotulo}</span>
                          </Link>
                        ) : null}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          // O SVG não é navegável por leitor de tela: o nome acessível resume o gráfico e a tabela traz os dados.
          <div role="img" aria-label={`${titulo}. ${descricao} Use "Ver como tabela" para ler os valores.`} style={{ height: altura }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={dadosGrafico}
                layout={horizontal ? 'vertical' : 'horizontal'}
                margin={horizontal ? { top: 4, right: margemDireita(formato, dados.map((d) => d.valor)), bottom: 4, left: 4 } : { top: 32, right: 12, bottom: 4, left: 12 }}
                accessibilityLayer={false}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={!horizontal} vertical={horizontal} stroke="#cbd5e1" />
                {horizontal ? (
                  <>
                    <XAxis type="number" hide domain={[0, 'dataMax']} />
                    <YAxis type="category" dataKey="nome" width={132} tick={{ fontSize: 12, fill: '#1f2937' }} tickLine={false} axisLine={false} interval={0} />
                  </>
                ) : (
                  <>
                    <XAxis type="category" dataKey="nome" tick={{ fontSize: 12, fill: '#1f2937' }} tickLine={false} interval={0} />
                    <YAxis type="number" hide domain={[0, 'dataMax']} />
                  </>
                )}
                <Bar
                  dataKey="valor"
                  fill={CORES_GRAFICO[cor]}
                  radius={3}
                  maxBarSize={ESPESSURA_MAXIMA_BARRA}
                  isAnimationActive={false}
                  cursor={comLinks ? 'pointer' : undefined}
                  onClick={(d: { href?: string; valor?: number }) => {
                    if (d.href && (d.valor ?? 0) > 0) router.push(d.href);
                  }}
                >
                  <LabelList
                    dataKey="valor"
                    position={horizontal ? 'right' : 'top'}
                    formatter={(v: unknown) => rotuloNaBarra(formato, Number(v))}
                    style={{ fontSize: 12, fontWeight: 600, fill: '#111827' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}
