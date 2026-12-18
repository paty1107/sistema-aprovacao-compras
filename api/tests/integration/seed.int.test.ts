import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import type { Etapa, Perfil } from '../../src/generated/prisma/enums.js';
import { DEPARTAMENTOS, executarSeed, PESSOAS, type ResultadoSeed } from '../../prisma/seed/executar-seed.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });

// ---------------------------------------------------------------------------
// Modelo simples dos dados lidos do banco + validador das regras do sistema
// ---------------------------------------------------------------------------

interface Passo {
  etapaOrigem: Etapa | null;
  etapaDestino: Etapa;
  criadoEm: Date;
  comentario: string | null;
  usuario: { id: string; perfil: Perfil };
}
interface Sol {
  numero: number;
  etapaAtual: Etapa;
  criadoEm: Date;
  atualizadoEm: Date;
  etapaIniciadaEm: Date;
  prazoEtapaAtual: Date | null;
  motivoReprovacao: string | null;
  solicitante: { id: string; perfil: Perfil };
  departamento: { nome: string; gestorId: string | null };
  itens: string[];
  historico: Passo[];
  cotacoes: { criadoEm: Date; valorTotal: number; selecionada: boolean; criadoPor: { perfil: Perfil } }[];
}

const FINAIS: Etapa[] = ['CONCLUIDA', 'REPROVADA', 'CANCELADA'];
/** Etapas que carregam prazo (RASCUNHO e finais ficam sem prazo). */
const ETAPAS_COM_PRAZO: Etapa[] = ['APROVACAO_GESTOR', 'COTACAO', 'APROVACAO_FINANCEIRA'];
const HORA = 3_600_000;

/** Devolve a lista de violações (vazia = consistente). */
function validar(sols: Sol[], agora: Date, sla: Record<string, number>, limite: number): string[] {
  const erros: string[] = [];
  for (const s of sols) {
    const id = `#${s.numero}`;
    const h = s.historico;
    const err = (m: string) => erros.push(`${id}: ${m}`);

    if (s.itens.length === 0) err('sem itens');

    // ── cadeia do histórico e datas em ordem ──
    const primeiro = h[0];
    if (!primeiro || primeiro.etapaOrigem !== null || primeiro.etapaDestino !== 'RASCUNHO') err('histórico não começa na criação');
    if (primeiro && (primeiro.criadoEm.getTime() !== s.criadoEm.getTime() || primeiro.usuario.id !== s.solicitante.id)) {
      err('registro de criação inconsistente com a solicitação');
    }
    h.forEach((p, i) => {
      const ant = h[i - 1];
      if (ant) {
        if (p.etapaOrigem !== ant.etapaDestino) err(`passo ${i}: origem ${p.etapaOrigem} ≠ destino anterior ${ant.etapaDestino}`);
        if (p.criadoEm <= ant.criadoEm) err(`passo ${i}: data não é posterior ao passo anterior`);
      }
      if (p.criadoEm <= s.criadoEm && i > 0) err(`passo ${i}: anterior ou igual à criação`);
      if (p.criadoEm > agora) err(`passo ${i}: no futuro`);
    });
    const ultimo = h[h.length - 1];
    if (ultimo?.etapaDestino !== s.etapaAtual) err('etapa atual difere do último destino do histórico');
    if (ultimo && ultimo.criadoEm.getTime() !== s.etapaIniciadaEm.getTime()) err('etapaIniciadaEm difere da última transição');
    if (s.etapaIniciadaEm < s.criadoEm) err('etapa iniciada antes da criação');
    if (s.criadoEm > agora) err('criada no futuro');
    if (s.atualizadoEm < s.etapaIniciadaEm) err('atualizadoEm anterior à entrada na etapa');

    // ── prazo ──
    const horasSla = ETAPAS_COM_PRAZO.includes(s.etapaAtual) ? sla[s.etapaAtual] : undefined;
    if (horasSla === undefined) {
      if (s.prazoEtapaAtual !== null) err(`etapa ${s.etapaAtual} não deveria ter prazo`);
    } else if (!s.prazoEtapaAtual) {
      err('sem prazo');
    } else {
      if (s.prazoEtapaAtual <= s.etapaIniciadaEm) err('prazo anterior ou igual à entrada na etapa');
      if (s.prazoEtapaAtual.getTime() !== s.etapaIniciadaEm.getTime() + horasSla * HORA) err('prazo ≠ entrada + SLA da etapa');
    }
    if (s.etapaAtual === 'REPROVADA' && !s.motivoReprovacao) err('reprovada sem motivo');

    // ── autores de cada transição ──
    h.forEach((p, i) => {
      if (i === 0) return;
      const ctx = `passo ${i} (${p.etapaOrigem}→${p.etapaDestino})`;
      const por = p.usuario;
      const ehDono = por.id === s.solicitante.id;
      const ehGestorDoDepto = por.perfil === 'GESTOR' && por.id === s.departamento.gestorId;
      const par = `${p.etapaOrigem}>${p.etapaDestino}`;
      switch (par) {
        case 'RASCUNHO>APROVACAO_GESTOR':
          if (!(por.perfil === 'SOLICITANTE' && ehDono)) err(`${ctx}: só o solicitante dono submete`);
          break;
        case 'APROVACAO_GESTOR>COTACAO':
        case 'APROVACAO_GESTOR>REPROVADA':
        case 'APROVACAO_GESTOR>RASCUNHO':
          if (!ehGestorDoDepto) err(`${ctx}: só o gestor do departamento decide`);
          if (ehDono) err(`${ctx}: ninguém decide a própria solicitação`);
          if (par === 'APROVACAO_GESTOR>RASCUNHO' && !p.comentario) err(`${ctx}: devolução sem comentário`);
          break;
        case 'COTACAO>APROVACAO_FINANCEIRA':
        case 'COTACAO>CONCLUIDA':
          if (por.perfil !== 'COMPRAS') err(`${ctx}: só COMPRAS avança a cotação`);
          break;
        case 'APROVACAO_FINANCEIRA>CONCLUIDA':
        case 'APROVACAO_FINANCEIRA>REPROVADA':
          if (por.perfil !== 'FINANCEIRO') err(`${ctx}: só FINANCEIRO decide`);
          if (ehDono) err(`${ctx}: ninguém decide a própria solicitação`);
          break;
        case 'RASCUNHO>CANCELADA':
        case 'APROVACAO_GESTOR>CANCELADA':
          if (!(por.perfil === 'ADMIN' || (ehDono && por.perfil === 'SOLICITANTE'))) err(`${ctx}: só o dono ou ADMIN cancela`);
          break;
        case 'COTACAO>CANCELADA':
        case 'APROVACAO_FINANCEIRA>CANCELADA':
          if (por.perfil !== 'ADMIN') err(`${ctx}: só ADMIN cancela nesta etapa`);
          break;
        default:
          err(`${ctx}: transição inexistente na máquina de estados`);
      }
      if (par === 'COTACAO>CONCLUIDA' || par === 'COTACAO>APROVACAO_FINANCEIRA') {
        const sel = s.cotacoes.find((c) => c.selecionada);
        if (!sel) err(`${ctx}: avançou sem cotação selecionada`);
        else if (par === 'COTACAO>CONCLUIDA' && sel.valorTotal > limite) err(`${ctx}: dispensa com valor acima do limite`);
        else if (par === 'COTACAO>APROVACAO_FINANCEIRA' && sel.valorTotal <= limite) err(`${ctx}: financeiro para valor dentro do limite`);
      }
    });

    // ── cotações: só a partir de COTACAO, feitas por COMPRAS dentro da janela da etapa ──
    const entrada = h.find((p) => p.etapaDestino === 'COTACAO');
    if (s.cotacoes.length > 0 && !entrada) err('tem cotações mas nunca chegou à etapa COTACAO');
    if (entrada) {
      const saida = h.find((p) => p.etapaOrigem === 'COTACAO');
      for (const c of s.cotacoes) {
        if (c.criadoEm < entrada.criadoEm) err('cotação registrada antes da entrada em COTACAO');
        if (saida && c.criadoEm > saida.criadoEm) err('cotação registrada depois de sair de COTACAO');
        if (c.criadoPor.perfil !== 'COMPRAS') err('cotação criada por perfil diferente de COMPRAS');
      }
    }
    if (s.cotacoes.filter((c) => c.selecionada).length > 1) err('mais de uma cotação selecionada');
  }
  return erros;
}

// ---------------------------------------------------------------------------

let resultado: ResultadoSeed;
let sols: Sol[] = [];
let sla: Record<string, number> = {};
let limite = 0;

beforeAll(async () => {
  resultado = await executarSeed({ prisma, agora: new Date(), saltRounds: 4 });
  const rows = await prisma.solicitacao.findMany({
    where: { id: { in: resultado.solicitacoes.map((s) => s.id) } },
    orderBy: { numero: 'asc' },
    include: {
      solicitante: { select: { id: true, perfil: true } },
      departamento: { select: { nome: true, gestorId: true } },
      itens: true,
      historico: { orderBy: { criadoEm: 'asc' }, include: { usuario: { select: { id: true, perfil: true } } } },
      cotacoes: { orderBy: { criadoEm: 'asc' }, include: { criadoPor: { select: { perfil: true } } } },
    },
  });
  sols = rows.map((r) => ({ ...r, itens: r.itens.map((i) => i.id), cotacoes: r.cotacoes.map((c) => ({ ...c, valorTotal: Number(c.valorTotal) })) }));
  const cfg = await prisma.configuracaoSLA.findMany();
  sla = Object.fromEntries(cfg.map((c) => [c.etapa, c.prazoHoras]));
  limite = Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira);
});

afterAll(async () => {
  // Remove tudo que o seed criou, inclusive restos de uma execução que falhou no meio.
  const donos = await prisma.usuario.findMany({ where: { email: { in: PESSOAS.map((p) => p.email) } }, select: { id: true } });
  await prisma.solicitacao.deleteMany({ where: { solicitanteId: { in: donos.map((u) => u.id) } } });
  await prisma.departamento.updateMany({ where: { nome: { in: [...DEPARTAMENTOS] } }, data: { gestorId: null } });
  await prisma.usuario.deleteMany({ where: { email: { in: PESSOAS.map((p) => p.email) } } });
  await prisma.departamento.deleteMany({ where: { nome: { in: [...DEPARTAMENTOS] } } });
  await prisma.$disconnect();
});

describe('consistência do seed', () => {
  it('o SLA e o limite de dispensa validados são os configurados no banco', () => {
    for (const etapa of ETAPAS_COM_PRAZO) expect(sla[etapa], etapa).toBeGreaterThan(0);
    expect(limite).toBeGreaterThan(0);
  });

  it('datas em ordem, prazos = entrada + SLA, autores com o perfil certo e cotações só a partir de COTACAO', () => {
    expect(sols.length).toBeGreaterThanOrEqual(20);
    expect(validar(sols, resultado.agora, sla, limite)).toEqual([]);
  });

  it('o validador detecta violações (aprovação pela própria solicitante, prazo antes da criação, cotação precoce)', () => {
    const base = sols.find((s) => s.etapaAtual === 'COTACAO' && s.cotacoes.length > 0)!;
    const clone = (): Sol => structuredClone(base);

    // Alice (solicitante) "aprova" a própria solicitação
    const a = clone();
    const aprov = a.historico.find((p) => p.etapaOrigem === 'APROVACAO_GESTOR')!;
    aprov.usuario = { ...a.solicitante };
    expect(validar([a], resultado.agora, sla, limite).join('\n')).toMatch(/só o gestor do departamento decide/);

    // etapa iniciada antes da criação (com prazo recalculado coerente com ela)
    const b = clone();
    b.etapaIniciadaEm = new Date(b.criadoEm.getTime() - 4 * 24 * HORA);
    expect(validar([b], resultado.agora, sla, limite).join('\n')).toMatch(/etapa iniciada antes da criação/);

    // prazo anterior à criação (e, portanto, à entrada na etapa)
    const b2 = clone();
    b2.prazoEtapaAtual = new Date(b2.criadoEm.getTime() - 1 * HORA);
    expect(validar([b2], resultado.agora, sla, limite).join('\n')).toMatch(/prazo anterior ou igual à entrada na etapa/);

    // cotação em solicitação que nunca chegou a COTACAO
    const rascunho = sols.find((s) => s.etapaAtual === 'RASCUNHO')!;
    const c: Sol = { ...structuredClone(rascunho), cotacoes: structuredClone(base.cotacoes) };
    expect(validar([c], resultado.agora, sla, limite).join('\n')).toMatch(/nunca chegou à etapa COTACAO/);
  });
});

describe('cobertura do seed', () => {
  it('há solicitações em todas as etapas', () => {
    const etapas = new Set(sols.map((s) => s.etapaAtual));
    for (const e of ['RASCUNHO', 'APROVACAO_GESTOR', 'COTACAO', 'APROVACAO_FINANCEIRA', 'CONCLUIDA', 'REPROVADA', 'CANCELADA'] as Etapa[]) {
      expect(etapas.has(e), e).toBe(true);
    }
  });

  it('o departamento do Bob (TI) tem ao menos 2 solicitações aguardando a aprovação dele', () => {
    const doBob = sols.filter((s) => s.departamento.nome === 'TI' && s.etapaAtual === 'APROVACAO_GESTOR');
    expect(doBob.length).toBeGreaterThanOrEqual(2);
  });

  it('há variedade de solicitantes e departamentos', () => {
    expect(new Set(sols.map((s) => s.solicitante.id)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(sols.map((s) => s.departamento.nome)).size).toBeGreaterThanOrEqual(3);
  });

  it('há concluídas com e sem aprovação financeira, reprovadas (gestor e financeiro), devolvidas e canceladas', () => {
    const passos = sols.flatMap((s) => s.historico.map((p) => `${p.etapaOrigem}>${p.etapaDestino}`));
    for (const par of [
      'APROVACAO_FINANCEIRA>CONCLUIDA', 'COTACAO>CONCLUIDA',
      'APROVACAO_GESTOR>REPROVADA', 'APROVACAO_FINANCEIRA>REPROVADA',
      'APROVACAO_GESTOR>RASCUNHO',
      'RASCUNHO>CANCELADA', 'APROVACAO_GESTOR>CANCELADA', 'COTACAO>CANCELADA',
    ]) expect(passos, par).toContain(par);
  });

  it('há solicitações atrasadas e outras no prazo, e etapas finais nunca atrasadas', () => {
    const emAndamento = sols.filter((s) => !FINAIS.includes(s.etapaAtual) && s.prazoEtapaAtual);
    const atrasadas = emAndamento.filter((s) => s.prazoEtapaAtual! < resultado.agora);
    expect(atrasadas.length).toBeGreaterThanOrEqual(3);
    expect(new Set(atrasadas.map((s) => s.etapaAtual)).size).toBeGreaterThanOrEqual(3);
    expect(emAndamento.length - atrasadas.length).toBeGreaterThanOrEqual(3);
    expect(sols.filter((s) => FINAIS.includes(s.etapaAtual)).every((s) => s.prazoEtapaAtual === null)).toBe(true);
  });
});
