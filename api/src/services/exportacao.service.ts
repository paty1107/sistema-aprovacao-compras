import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { Etapa } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';
import { calcularWhereDaConsulta, calcularWhereVisibilidade } from '../helpers/visibilidade.js';
import type { FiltrosExport, SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';
import type { UsuarioReq } from './solicitacao.service.js';
import type { SolicitacaoResumoExport } from '../repositories/solicitacao.repository.js';

export const LIMITE_EXCEL = 10_000;
const ETAPAS_FINAIS: Etapa[] = ['CONCLUIDA', 'REPROVADA', 'CANCELADA'];

export interface ExportacaoService {
  gerarPdf(id: string, usuario: UsuarioReq): Promise<{ buffer: Buffer; filename: string }>;
  exportarExcel(
    filtros: FiltrosExport,
    usuario: UsuarioReq,
  ): Promise<{ buffer: Buffer; filename: string }>;
}

// ── tipos internos ────────────────────────────────────────────────────────────

interface ItemDetalhes {
  descricao: string;
  quantidade: number;
  valorUnitarioEstimado: { toNumber(): number };
}

interface CotacaoDetalhes {
  fornecedor: string;
  valorTotal: { toNumber(): number };
  prazoEntregaDias: number;
  observacao: string | null;
  selecionada: boolean;
  criadoEm: Date;
}

interface HistoricoDetalhes {
  etapaOrigem: Etapa | null;
  etapaDestino: Etapa;
  criadoEm: Date;
  comentario: string | null;
  usuario: { nome: string } | null;
}

interface AnexoDetalhes {
  nomeOriginal: string;
  mimeType: string;
  tamanhoBytes: number;
  criadoEm: Date;
}

interface SolicitacaoDetalhes {
  id: string;
  numero: number;
  titulo: string;
  justificativa: string;
  etapaAtual: Etapa;
  criadoEm: Date;
  etapaIniciadaEm: Date;
  prazoEtapaAtual: Date | null;
  motivoReprovacao: string | null;
  solicitante: { nome: string; email: string };
  departamento: { nome: string };
  itens: ItemDetalhes[];
  cotacoes: CotacaoDetalhes[];
  historico: HistoricoDetalhes[];
  anexos: AnexoDetalhes[];
}

// ── utilidades ───────────────────────────────────────────────────────────────

const FUSO = 'America/Sao_Paulo';

function formatarData(d: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(d);
}

function formatarDataCurta(d: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(d);
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor);
}

/**
 * O Excel não guarda fuso: grava o relógio "de parede". Convertemos o instante
 * para os componentes em America/Sao_Paulo e os gravamos como se fossem UTC,
 * para a planilha exibir a data/hora de São Paulo.
 */
export function paraRelogioSaoPaulo(d: Date): Date {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: FUSO, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(d).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return new Date(Date.UTC(
    Number(partes['year']), Number(partes['month']) - 1, Number(partes['day']),
    Number(partes['hour']), Number(partes['minute']), Number(partes['second']),
  ));
}

/** Protege contra formula injection (OWASP): = + - @ TAB CR no início da célula. */
export function sanitizarTexto(valor: string): string {
  return /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
}

function labelEtapa(etapa: Etapa): string {
  const mapa: Record<Etapa, string> = {
    RASCUNHO: 'Rascunho',
    APROVACAO_GESTOR: 'Aprovação do Gestor',
    COTACAO: 'Cotação',
    APROVACAO_FINANCEIRA: 'Aprovação Financeira',
    CONCLUIDA: 'Concluída',
    REPROVADA: 'Reprovada',
    CANCELADA: 'Cancelada',
  };
  return mapa[etapa] ?? etapa;
}

/** Mesma regra da listagem (prazoEtapaAtual < agora); etapas finais nunca contam. */
function estaAtrasada(etapa: Etapa, prazo: Date | null, agora: Date): boolean {
  return !ETAPAS_FINAIS.includes(etapa) && prazo !== null && prazo < agora;
}

// ── geração de PDF ───────────────────────────────────────────────────────────

const MARGEM = 50;
const RODAPE_Y_RESERVA = 70; // espaço reservado ao rodapé na base da página

function gerarBufferPdf(sol: SolicitacaoDetalhes): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGEM, left: MARGEM, right: MARGEM, bottom: RODAPE_Y_RESERVA },
      bufferPages: true,
      info: { Title: `Solicitação ${sol.numero} — ${sol.titulo}`, Author: 'FlowDesk' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const L = MARGEM;
    const W = doc.page.width - 2 * MARGEM;
    const limiteY = () => doc.page.height - RODAPE_Y_RESERVA;
    const garantirEspaco = (altura: number) => {
      if (doc.y + altura > limiteY()) doc.addPage();
    };
    const linhaDivisoria = (cor = '#cccccc') => {
      doc.save().moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.5).strokeColor(cor).stroke().restore();
    };
    const secao = (titulo: string) => {
      garantirEspaco(50);
      doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor('black').text(titulo, L, doc.y);
      doc.moveDown(0.3);
    };

    // ── Cabeçalho ──
    doc.font('Helvetica-Bold').fontSize(18).text(`Solicitação Nº ${sol.numero}`, L, MARGEM, { width: W });
    doc.font('Helvetica-Bold').fontSize(13).text(sol.titulo, L, doc.y + 2, { width: W });
    doc.moveDown(0.5);
    linhaDivisoria('#000000');

    // ── Dados gerais ──
    secao('Dados gerais');
    doc.fontSize(10);
    const info = (rotulo: string, valor: string) => {
      garantirEspaco(16);
      doc.font('Helvetica').text(`${rotulo}: `, L, doc.y, { continued: true, width: W })
        .font('Helvetica-Bold').text(valor).font('Helvetica');
    };
    info('Solicitante', `${sol.solicitante.nome} (${sol.solicitante.email})`);
    info('Departamento', sol.departamento.nome);
    info('Etapa atual', labelEtapa(sol.etapaAtual));
    info('Criada em', formatarData(sol.criadoEm));
    info('Etapa iniciada em', formatarData(sol.etapaIniciadaEm));
    info('Prazo da etapa', sol.prazoEtapaAtual ? formatarData(sol.prazoEtapaAtual) : '—');
    if (sol.motivoReprovacao) info('Motivo de reprovação', sol.motivoReprovacao);
    doc.moveDown(0.4).font('Helvetica-Bold').text('Justificativa:', L, doc.y);
    doc.font('Helvetica').text(sol.justificativa, L, doc.y, { width: W });

    // ── Itens ──
    secao('Itens');
    const cDesc = L, wDesc = 260;
    const cQtd = L + 270, wQtd = 40;
    const cVu = L + 320, wVu = 85;
    const cSub = L + 410, wSub = W - 410;
    const cabecalhoItens = () => {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(9);
      doc.text('Descrição', cDesc, y, { width: wDesc });
      doc.text('Qtd', cQtd, y, { width: wQtd, align: 'right' });
      doc.text('Valor unit.', cVu, y, { width: wVu, align: 'right' });
      doc.text('Subtotal', cSub, y, { width: wSub, align: 'right' });
      doc.y = y + 14;
      linhaDivisoria();
      doc.y += 4;
    };
    cabecalhoItens();

    let totalItens = 0;
    doc.font('Helvetica').fontSize(9);
    for (const item of sol.itens) {
      const vu = item.valorUnitarioEstimado.toNumber();
      const sub = vu * item.quantidade;
      totalItens += sub;
      const h = doc.font('Helvetica').fontSize(9).heightOfString(item.descricao, { width: wDesc });
      if (doc.y + h > limiteY()) { doc.addPage(); cabecalhoItens(); doc.font('Helvetica').fontSize(9); }
      const y = doc.y;
      doc.text(item.descricao, cDesc, y, { width: wDesc });
      doc.text(String(item.quantidade), cQtd, y, { width: wQtd, align: 'right' });
      doc.text(formatarMoeda(vu), cVu, y, { width: wVu, align: 'right' });
      doc.text(formatarMoeda(sub), cSub, y, { width: wSub, align: 'right' });
      doc.y = y + Math.max(h, 11) + 4;
    }
    garantirEspaco(24);
    linhaDivisoria();
    doc.y += 4;
    const yTotal = doc.y;
    doc.font('Helvetica-Bold').fontSize(10);
    doc.text('Total estimado', cDesc, yTotal, { width: wDesc + 120 });
    doc.text(formatarMoeda(totalItens), cSub - 20, yTotal, { width: wSub + 20, align: 'right' });
    doc.y = yTotal + 16;

    // ── Cotações ──
    if (sol.cotacoes.length > 0) {
      secao('Cotações');
      const PAD = 5;
      for (const cot of sol.cotacoes) {
        const fonteTitulo = cot.selecionada ? 'Helvetica-Bold' : 'Helvetica';
        const titulo = cot.selecionada ? `${cot.fornecedor} (selecionada)` : cot.fornecedor;
        const detalhe = `Valor: ${formatarMoeda(cot.valorTotal.toNumber())}  ·  Prazo de entrega: ${cot.prazoEntregaDias} dia(s)  ·  Registrada em ${formatarDataCurta(cot.criadoEm)}`;
        const obs = cot.observacao ? `Obs.: ${cot.observacao}` : null;
        // Altura real do bloco, medida antes de desenhar (o fundo precisa cobrir exatamente o conteúdo)
        const hTitulo = doc.font(fonteTitulo).fontSize(10).heightOfString(titulo, { width: W - 2 * PAD });
        const hDetalhe = doc.font(fonteTitulo).fontSize(9).heightOfString(detalhe, { width: W - 2 * PAD });
        const hObs = obs ? doc.font('Helvetica').fontSize(9).heightOfString(obs, { width: W - 2 * PAD }) : 0;
        const altura = hTitulo + hDetalhe + hObs + 2 * PAD;

        garantirEspaco(altura + 8);
        const y = doc.y;
        if (cot.selecionada) {
          doc.save().rect(L, y, W, altura).fillColor('#e8f1fb').fill().restore();
        }
        let cy = y + PAD;
        doc.fillColor('black').font(fonteTitulo).fontSize(10).text(titulo, L + PAD, cy, { width: W - 2 * PAD });
        cy += hTitulo;
        doc.font(fonteTitulo).fontSize(9).text(detalhe, L + PAD, cy, { width: W - 2 * PAD });
        cy += hDetalhe;
        if (obs) doc.font('Helvetica').fontSize(9).text(obs, L + PAD, cy, { width: W - 2 * PAD });
        doc.y = y + altura + 8; // espaço entre cotações: o fundo nunca invade a próxima
      }
    }

    // ── Histórico (linha do tempo) ──
    if (sol.historico.length > 0) {
      secao('Histórico');
      const xLinha = L + 6;
      sol.historico.forEach((h, i) => {
        const origem = h.etapaOrigem ? labelEtapa(h.etapaOrigem) : 'Criação';
        const titulo = `${origem} > ${labelEtapa(h.etapaDestino)}`;
        const meta = `${formatarData(h.criadoEm)}  ·  ${h.usuario?.nome ?? 'sistema'}`;
        const alturaBloco = 28 + (h.comentario
          ? doc.font('Helvetica').fontSize(9).heightOfString(`Comentário: ${h.comentario}`, { width: W - 24 })
          : 0);
        if (doc.y + alturaBloco > limiteY()) doc.addPage();
        const y = doc.y;
        const ultimo = i === sol.historico.length - 1;
        if (!ultimo) {
          doc.save().moveTo(xLinha, y + 7).lineTo(xLinha, y + alturaBloco + 8).lineWidth(1).strokeColor('#999999').stroke().restore();
        }
        doc.save().circle(xLinha, y + 5, 3.5).fillColor('#1f4e8c').fill().restore();
        doc.fillColor('black').font('Helvetica-Bold').fontSize(9).text(titulo, L + 20, y, { width: W - 20 });
        doc.font('Helvetica').fillColor('#555555').text(meta, L + 20, doc.y, { width: W - 20 });
        if (h.comentario) doc.fillColor('black').text(`Comentário: ${h.comentario}`, L + 20, doc.y, { width: W - 24 });
        doc.fillColor('black');
        doc.y += 8;
      });
    }

    // ── Rodapé: "Página X de Y" ──
    const total = doc.bufferedPageRange().count;
    const geradoEm = formatarData(new Date());
    for (let i = 0; i < total; i++) {
      doc.switchToPage(i);
      const margemInferior = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // evita que o texto do rodapé crie nova página
      doc.font('Helvetica').fontSize(8).fillColor('#666666')
        .text(`Gerado em ${geradoEm}`, L, doc.page.height - 40, { width: W / 2, align: 'left', lineBreak: false })
        .text(`Página ${i + 1} de ${total}`, L + W / 2, doc.page.height - 40, { width: W / 2, align: 'right', lineBreak: false });
      doc.page.margins.bottom = margemInferior;
    }
    doc.fillColor('black');

    doc.flushPages();
    doc.end();
  });
}

// ── geração de Excel ─────────────────────────────────────────────────────────

async function gerarBufferExcel(rows: SolicitacaoResumoExport[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FlowDesk';
  wb.created = new Date();
  const ws = wb.addWorksheet('Solicitações');

  ws.columns = [
    { header: 'Número', key: 'numero', width: 12 },
    { header: 'Título', key: 'titulo', width: 36 },
    { header: 'Solicitante', key: 'solicitante', width: 22 },
    { header: 'Departamento', key: 'departamento', width: 22 },
    { header: 'Etapa', key: 'etapa', width: 22 },
    { header: 'Valor estimado (itens)', key: 'valorEstimado', width: 28 },
    { header: 'Valor cotado', key: 'valorCotado', width: 18 },
    { header: 'Prazo', key: 'prazo', width: 18 },
    { header: 'Atrasada', key: 'atrasada', width: 14 },
    { header: 'Criado em', key: 'criadoEm', width: 18 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };

  const agora = new Date();
  for (const sol of rows) {
    const estimado = sol.itens.reduce((acc, i) => acc + i.valorUnitarioEstimado.toNumber() * i.quantidade, 0);
    ws.addRow({
      numero: sol.numero,
      titulo: sanitizarTexto(sol.titulo),
      solicitante: sanitizarTexto(sol.solicitante.nome),
      departamento: sanitizarTexto(sol.departamento.nome),
      etapa: labelEtapa(sol.etapaAtual),
      valorEstimado: Math.round(estimado * 100) / 100,
      valorCotado: sol.cotacaoSelecionada?.valorTotal.toNumber() ?? null,
      prazo: sol.prazoEtapaAtual ? paraRelogioSaoPaulo(sol.prazoEtapaAtual) : null,
      atrasada: estaAtrasada(sol.etapaAtual, sol.prazoEtapaAtual, agora) ? 'Sim' : 'Não',
      criadoEm: paraRelogioSaoPaulo(sol.criadoEm),
    });
  }

  ws.getColumn('valorEstimado').numFmt = '"R$" #,##0.00';
  ws.getColumn('valorCotado').numFmt = '"R$" #,##0.00';
  ws.getColumn('prazo').numFmt = 'dd/mm/yyyy hh:mm';
  ws.getColumn('criadoEm').numFmt = 'dd/mm/yyyy hh:mm';
  ws.getRow(1).eachCell((c) => { c.numFmt = 'General'; });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ── factory ───────────────────────────────────────────────────────────────────

export function criarExportacaoService(
  solicitacaoRepo: SolicitacaoRepository,
  usuarioRepo: UsuarioRepository,
  limiteExcel: number = LIMITE_EXCEL,
): ExportacaoService {
  return {
    async gerarPdf(id, usuario) {
      const whereVisibilidade = await calcularWhereVisibilidade(usuario, usuarioRepo);
      const sol = await solicitacaoRepo.buscarComDetalhes(id, whereVisibilidade);
      if (!sol) throw new AppError(404, 'Solicitação não encontrada');
      const detalhes = sol as SolicitacaoDetalhes;
      const buffer = await gerarBufferPdf(detalhes);
      return { buffer, filename: `solicitacao-${detalhes.numero}.pdf` };
    },

    async exportarExcel(filtros, usuario) {
      const whereVisibilidade = await calcularWhereDaConsulta(usuario, usuarioRepo, filtros.aguardandoMinhaAcao);
      const rows = await solicitacaoRepo.listarParaExport(filtros, whereVisibilidade, limiteExcel + 1);
      if (rows.length > limiteExcel) {
        throw new AppError(422, `A consulta retorna mais de ${limiteExcel} registros. Refine os filtros para exportar.`);
      }
      return { buffer: await gerarBufferExcel(rows), filename: 'solicitacoes.xlsx' };
    },
  };
}
