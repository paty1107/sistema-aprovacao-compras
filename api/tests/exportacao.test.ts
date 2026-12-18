import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../src/errors/app-error.js';
import type { SolicitacaoRepository, SolicitacaoResumoExport } from '../src/repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../src/repositories/usuario.repository.js';
import { criarExportacaoService, LIMITE_EXCEL, paraRelogioSaoPaulo, sanitizarTexto } from '../src/services/exportacao.service.js';

const dec = (n: number) => ({ toNumber: () => n });
const linha = (numero: number): SolicitacaoResumoExport => ({
  id: String(numero), numero, titulo: `S${numero}`, etapaAtual: 'RASCUNHO',
  criadoEm: new Date('2026-01-01T12:00:00Z'), prazoEtapaAtual: null,
  solicitante: { nome: 'X' }, departamento: { nome: 'Y' },
  itens: [{ quantidade: 1, valorUnitarioEstimado: dec(10) }], cotacaoSelecionada: null,
});

function criarService(rows: SolicitacaoResumoExport[], limite?: number) {
  const listarParaExport = vi.fn(async (_f: unknown, _w: unknown, take: number) => rows.slice(0, take));
  const repo = { listarParaExport } as unknown as SolicitacaoRepository;
  const svc = criarExportacaoService(repo, {} as UsuarioRepository, limite);
  return { svc, listarParaExport };
}

describe('exportação Excel — limite de linhas', () => {
  const admin = { id: 'a', perfil: 'ADMIN' as const };

  it('o limite padrão é 10.000 e a consulta pede limite + 1 linhas', async () => {
    const { svc, listarParaExport } = criarService([linha(1)]);
    await svc.exportarExcel({}, admin);
    expect(LIMITE_EXCEL).toBe(10_000);
    expect(listarParaExport).toHaveBeenCalledWith({}, {}, 10_001);
  });

  it('exatamente no limite → exporta', async () => {
    const { svc } = criarService([linha(1), linha(2), linha(3)], 3);
    const { buffer } = await svc.exportarExcel({}, admin);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('acima do limite → AppError 422', async () => {
    const { svc } = criarService([linha(1), linha(2), linha(3), linha(4)], 3);
    await expect(svc.exportarExcel({}, admin)).rejects.toMatchObject({ statusCode: 422 });
    await expect(svc.exportarExcel({}, admin)).rejects.toBeInstanceOf(AppError);
  });
});

describe('sanitizarTexto', () => {
  it.each(['=CMD()', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])('prefixa apóstrofo em %j', (v) => {
    expect(sanitizarTexto(v)).toBe(`'${v}`);
  });
  it.each(['Compra normal', 'a=b', '', ' =x'])('mantém %j', (v) => {
    expect(sanitizarTexto(v)).toBe(v);
  });
});

describe('paraRelogioSaoPaulo', () => {
  it('converte o instante UTC para o relógio de São Paulo', () => {
    expect(paraRelogioSaoPaulo(new Date('2026-03-10T01:30:00Z')).toISOString()).toBe('2026-03-09T22:30:00.000Z');
  });
});
