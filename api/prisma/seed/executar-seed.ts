/**
 * Seed de desenvolvimento.
 *
 * Todos os dados de solicitação são criados pelos mesmos services da API
 * (criar, adicionar itens, transicionar, cotar), sempre com o usuário que a
 * regra de negócio exige em cada etapa. Um relógio controlado fixa a data de
 * cada passo, produzindo um passado coerente:
 * criação < cada entrada de etapa < prazo da etapa.
 *
 * Nenhuma notificação por e-mail é disparada (o service roda sem NotificacaoService).
 */

import bcrypt from 'bcryptjs';
import { LIMITE_DISPENSA_PADRAO, SLA_PADRAO } from './setup-producao.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import type { Perfil } from '../../src/generated/prisma/enums.js';
import { criarRelogioControlado } from '../../src/lib/relogio.js';
import { criarCotacaoRepository } from '../../src/repositories/cotacao.repository.js';
import { criarSolicitacaoRepository } from '../../src/repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from '../../src/repositories/usuario.repository.js';
import { criarCotacaoService } from '../../src/services/cotacao.service.js';
import { criarSolicitacaoService, type UsuarioReq } from '../../src/services/solicitacao.service.js';

export const SENHA_EXEMPLO = 'Seed@123';
export const LIMITE_DISPENSA = LIMITE_DISPENSA_PADRAO;
/** Valores usados apenas se a configuração ainda não existir; a existente nunca é sobrescrita. */
export { SLA_PADRAO };

export const DEPARTAMENTOS = ['TI', 'Financeiro', 'Compras', 'RH', 'Marketing', 'Operações'] as const;

interface PessoaSeed {
  chave: string;
  nome: string;
  email: string;
  perfil: Perfil;
  departamento: (typeof DEPARTAMENTOS)[number] | null;
  /** Departamento que esta pessoa gere (perfil GESTOR). */
  gere?: (typeof DEPARTAMENTOS)[number];
}

export const PESSOAS: PessoaSeed[] = [
  { chave: 'alice', nome: 'Alice Solicitante', email: 'alice@flowdesk.local', perfil: 'SOLICITANTE', departamento: 'TI' },
  { chave: 'bruno', nome: 'Bruno Solicitante', email: 'bruno@flowdesk.local', perfil: 'SOLICITANTE', departamento: 'TI' },
  { chave: 'fernanda', nome: 'Fernanda Solicitante', email: 'fernanda@flowdesk.local', perfil: 'SOLICITANTE', departamento: 'RH' },
  { chave: 'helena', nome: 'Helena Solicitante', email: 'helena@flowdesk.local', perfil: 'SOLICITANTE', departamento: 'Marketing' },
  { chave: 'julia', nome: 'Júlia Solicitante', email: 'julia@flowdesk.local', perfil: 'SOLICITANTE', departamento: 'Operações' },
  { chave: 'bob', nome: 'Bob Gestor', email: 'bob@flowdesk.local', perfil: 'GESTOR', departamento: 'TI', gere: 'TI' },
  { chave: 'gustavo', nome: 'Gustavo Gestor', email: 'gustavo@flowdesk.local', perfil: 'GESTOR', departamento: 'RH', gere: 'RH' },
  { chave: 'igor', nome: 'Igor Gestor', email: 'igor@flowdesk.local', perfil: 'GESTOR', departamento: 'Marketing', gere: 'Marketing' },
  { chave: 'kleber', nome: 'Kleber Gestor', email: 'kleber@flowdesk.local', perfil: 'GESTOR', departamento: 'Operações', gere: 'Operações' },
  { chave: 'carol', nome: 'Carol Compras', email: 'carol@flowdesk.local', perfil: 'COMPRAS', departamento: 'Compras' },
  { chave: 'dan', nome: 'Dan Financeiro', email: 'dan@flowdesk.local', perfil: 'FINANCEIRO', departamento: 'Financeiro' },
  { chave: 'admin', nome: 'Admin FlowDesk', email: 'admin@flowdesk.local', perfil: 'ADMIN', departamento: null },
];

export interface OpcoesSeed {
  prisma: PrismaClient;
  /** "Agora" do seed; datas passadas são calculadas a partir dele. */
  agora?: Date;
  /** Apaga TODAS as solicitações (e dependentes) antes de recriar. Só para o CLI de desenvolvimento. */
  limpar?: boolean;
  saltRounds?: number;
  log?: (msg: string) => void;
}

export interface ResultadoSeed {
  agora: Date;
  solicitacoes: { id: string; numero: number; cenario: string }[];
}

type Pessoas = Record<string, { id: string; perfil: Perfil }>;

const HORA = 3_600_000;

export async function executarSeed({
  prisma, agora = new Date(), limpar = false, saltRounds = 12, log = () => {},
}: OpcoesSeed): Promise<ResultadoSeed> {
  if (limpar) {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE solicitacoes RESTART IDENTITY CASCADE');
  }

  // ── Base: departamentos, usuários, SLA e configuração ──────────────────────
  const senhaHash = await bcrypt.hash(SENHA_EXEMPLO, saltRounds);
  const deptIds: Record<string, string> = {};
  for (const nome of DEPARTAMENTOS) {
    deptIds[nome] = (await prisma.departamento.upsert({ where: { nome }, create: { nome }, update: {} })).id;
  }

  const pessoas: Pessoas = {};
  for (const p of PESSOAS) {
    const u = await prisma.usuario.upsert({
      where: { email: p.email },
      create: { nome: p.nome, email: p.email, senhaHash, perfil: p.perfil, departamentoId: p.departamento ? deptIds[p.departamento] : null },
      update: { nome: p.nome, perfil: p.perfil, departamentoId: p.departamento ? deptIds[p.departamento] : null, ativo: true },
    });
    pessoas[p.chave] = { id: u.id, perfil: u.perfil };
  }
  const gestorDe: Record<string, UsuarioReq> = {};
  for (const p of PESSOAS) {
    if (p.gere) {
      await prisma.departamento.update({ where: { id: deptIds[p.gere]! }, data: { gestorId: pessoas[p.chave]!.id } });
      gestorDe[p.gere] = pessoas[p.chave]!;
    }
  }

  for (const [etapa, prazoHoras] of Object.entries(SLA_PADRAO)) {
    await prisma.configuracaoSLA.upsert({
      where: { etapa: etapa as keyof typeof SLA_PADRAO },
      create: { etapa: etapa as keyof typeof SLA_PADRAO, prazoHoras },
      update: {},
    });
  }
  await prisma.configuracaoSistema.upsert({
    where: { id: 1 },
    create: { id: 1, limiteDispensaAprovacaoFinanceira: LIMITE_DISPENSA },
    update: {},
  });

  // As datas dos cenários "no prazo" / "atrasada" derivam do SLA realmente configurado.
  const slaCfg = Object.fromEntries((await prisma.configuracaoSLA.findMany()).map((c) => [c.etapa, c.prazoHoras]));
  const G = slaCfg['APROVACAO_GESTOR'] ?? SLA_PADRAO.APROVACAO_GESTOR;
  const C = slaCfg['COTACAO'] ?? SLA_PADRAO.COTACAO;
  const F = slaCfg['APROVACAO_FINANCEIRA'] ?? SLA_PADRAO.APROVACAO_FINANCEIRA;
  if (Math.min(G, C, F) < 12) throw new Error('SLA menor que 12 h não é suportado pelo seed');
  /** Entrou na etapa há ~1/3 do SLA: dentro do prazo. */
  const noPrazo = (sla: number) => Math.max(10, Math.floor(sla / 3));
  /** Entrou na etapa 12 h depois de o prazo vencer: atrasada. */
  const atrasada = (sla: number) => sla + 12;

  const limiteCfg = Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira);
  if (limiteCfg < 3200 || limiteCfg > 14000) {
    throw new Error(`Limite de dispensa (R$ ${limiteCfg}) fora do intervalo esperado pelo seed (R$ 3.200 a R$ 14.000)`);
  }

  // ── Services da API, com relógio controlado ────────────────────────────────
  const relogio = criarRelogioControlado(agora);
  const usuarioRepo = criarUsuarioRepository(prisma);
  const solicitacaoRepo = criarSolicitacaoRepository(prisma, relogio.agora);
  const solicitacaoService = criarSolicitacaoService(solicitacaoRepo, usuarioRepo);
  const cotacaoService = criarCotacaoService(criarCotacaoRepository(prisma, relogio.agora), solicitacaoRepo, usuarioRepo);

  const departamentoDe = new Map(PESSOAS.map((p) => [p.chave, p.departamento]));
  const resultado: ResultadoSeed = { agora, solicitacoes: [] };

  type Item = { descricao: string; quantidade: number; valorUnitarioEstimado: number };

  /** Uma solicitação em andamento. `h` é sempre "horas atrás" e só pode diminuir. */
  class Cena {
    private ultimo = Infinity;
    private constructor(
      readonly id: string,
      private readonly solicitante: UsuarioReq,
      private readonly depto: string,
    ) {}

    static async criar(
      cenario: string, quem: string, h: number,
      titulo: string, justificativa: string, itens: [Item, ...Item[]],
    ): Promise<Cena> {
      const solicitante = pessoas[quem]!;
      const cena0 = new Cena('', solicitante, departamentoDe.get(quem)!);
      cena0.em(h);
      const [primeiro, ...resto] = itens;
      const criada = (await solicitacaoService.criar({ titulo, justificativa, itens: [primeiro] }, solicitante)) as { id: string; numero: number };
      const cena = new Cena(criada.id, solicitante, departamentoDe.get(quem)!);
      cena.ultimo = h;
      for (const item of resto) await solicitacaoService.adicionarItem(criada.id, item, solicitante);
      resultado.solicitacoes.push({ id: criada.id, numero: criada.numero, cenario });
      return cena;
    }

    private em(h: number): void {
      if (h > this.ultimo) throw new Error(`Seed incoerente: passo em ${h}h atrás depois de ${this.ultimo}h atrás`);
      if (h < 0) throw new Error('Seed incoerente: passo no futuro');
      this.ultimo = h;
      relogio.definir(new Date(agora.getTime() - h * HORA));
    }

    private gestor(): UsuarioReq { return gestorDe[this.depto]!; }

    private async transicionar(h: number, quem: UsuarioReq, acao: Parameters<typeof solicitacaoService.transicionar>[1]['acao'], extra: { motivo?: string; comentario?: string } = {}) {
      this.em(h);
      await solicitacaoService.transicionar(this.id, { acao, ...extra }, quem);
      return this;
    }

    submeter(h: number) { return this.transicionar(h, this.solicitante, 'SUBMETER'); }
    aprovarGestor(h: number) { return this.transicionar(h, this.gestor(), 'APROVAR_GESTOR'); }
    devolver(h: number, comentario: string) { return this.transicionar(h, this.gestor(), 'DEVOLVER', { comentario }); }
    reprovarGestor(h: number, motivo: string) { return this.transicionar(h, this.gestor(), 'REPROVAR_GESTOR', { motivo }); }
    avancarCotacao(h: number) { return this.transicionar(h, pessoas['carol']!, 'AVANCAR_COTACAO'); }
    aprovarFinanceiro(h: number) { return this.transicionar(h, pessoas['dan']!, 'APROVAR_FINANCEIRO'); }
    reprovarFinanceiro(h: number, motivo: string) { return this.transicionar(h, pessoas['dan']!, 'REPROVAR_FINANCEIRO', { motivo }); }
    cancelarPeloSolicitante(h: number, comentario: string) { return this.transicionar(h, this.solicitante, 'CANCELAR', { comentario }); }
    cancelarPorAdmin(h: number, comentario: string) { return this.transicionar(h, pessoas['admin']!, 'CANCELAR', { comentario }); }

    /** Compras registra cotações (cada uma com sua hora) e, opcionalmente, seleciona uma. */
    async cotar(cotacoes: { h: number; fornecedor: string; valor: number; prazoDias: number; obs?: string }[], selecionada?: number) {
      const criadas: string[] = [];
      for (const c of cotacoes) {
        this.em(c.h);
        const nova = (await cotacaoService.criar(this.id, {
          fornecedor: c.fornecedor, valorTotal: c.valor, prazoEntregaDias: c.prazoDias, observacao: c.obs,
        }, pessoas['carol']!)) as { id: string };
        criadas.push(nova.id);
      }
      if (selecionada !== undefined) await cotacaoService.selecionar(this.id, criadas[selecionada]!, pessoas['carol']!);
      return this;
    }
  }

  const d = (dias: number, horas = 0) => dias * 24 + horas;
  const notebook = (q: number): Item => ({ descricao: 'Notebook 16 GB / 512 GB SSD', quantidade: q, valorUnitarioEstimado: 6200 });

  // ── 1. Rascunhos ───────────────────────────────────────────────────────────
  await Cena.criar('rascunho recente', 'alice', 3, 'Materiais de escritório', 'Papel, canetas e grampos para o trimestre',
    [{ descricao: 'Resma de papel A4', quantidade: 20, valorUnitarioEstimado: 28.9 }, { descricao: 'Caixa de canetas azuis (50 un.)', quantidade: 2, valorUnitarioEstimado: 54 }]);
  await Cena.criar('rascunho antigo', 'bruno', d(8), 'Monitores ultrawide', 'Substituir monitores antigos da equipe de desenvolvimento',
    [{ descricao: 'Monitor ultrawide 29"', quantidade: 4, valorUnitarioEstimado: 1450 }]);

  // ── 2. Devolvidas ──────────────────────────────────────────────────────────
  const devolvida = await Cena.criar('devolvida (volta a rascunho)', 'alice', d(5), 'Cadeiras ergonômicas', 'Substituição de cadeiras danificadas no setor de TI',
    [{ descricao: 'Cadeira ergonômica com apoio lombar', quantidade: 12, valorUnitarioEstimado: 950 }]);
  await devolvida.submeter(d(5) - 2);
  await devolvida.devolver(d(5) - 20, 'Detalhar o modelo e a quantidade por setor antes de reenviar.');

  const reenviada = await Cena.criar('devolvida e reenviada (aguardando gestor)', 'fernanda', noPrazo(G) + 14, 'Treinamento de liderança', 'Programa de capacitação para novos coordenadores de RH',
    [{ descricao: 'Turma de treinamento (16 h)', quantidade: 1, valorUnitarioEstimado: 9800 }]);
  await reenviada.submeter(noPrazo(G) + 12);
  await reenviada.devolver(noPrazo(G) + 10, 'Incluir cronograma e número de participantes.');
  await reenviada.submeter(noPrazo(G));

  // ── 3. Aprovação do gestor ─────────────────────────────────────────────────
  const gestorNoPrazo = await Cena.criar('aprovação do gestor no prazo', 'fernanda', noPrazo(G) + 3, 'Pesquisa de clima organizacional', 'Contratação de plataforma para a pesquisa anual de clima',
    [{ descricao: 'Plataforma de pesquisa (licença anual)', quantidade: 1, valorUnitarioEstimado: 7400 }]);
  await gestorNoPrazo.submeter(noPrazo(G));

  const gestorAtrasada = await Cena.criar('aprovação do gestor ATRASADA', 'helena', atrasada(G) + 3, 'Impulsionamento de campanha', 'Verba de mídia paga para o lançamento do segundo semestre',
    [{ descricao: 'Pacote de mídia paga (30 dias)', quantidade: 1, valorUnitarioEstimado: 12000 }]);
  await gestorAtrasada.submeter(atrasada(G)); // prazo vencido há 12 h

  // Departamento do Bob (TI): duas solicitações aguardando a aprovação dele, para a demonstração do gestor.
  const tiNoPrazo = await Cena.criar('aprovação do gestor no prazo (TI)', 'alice', noPrazo(G) + 5, 'Fones com cancelamento de ruído', 'Fones para a equipe de suporte, que atende em ambiente aberto',
    [{ descricao: 'Headset USB com cancelamento de ruído', quantidade: 10, valorUnitarioEstimado: 420 }]);
  await tiNoPrazo.submeter(noPrazo(G) + 2);

  const tiAtrasada = await Cena.criar('aprovação do gestor ATRASADA (TI)', 'bruno', atrasada(G) + 6, 'Docking stations', 'Estações de acoplamento para o novo espaço de trabalho híbrido',
    [{ descricao: 'Docking station USB-C', quantidade: 8, valorUnitarioEstimado: 890 }]);
  await tiAtrasada.submeter(atrasada(G)); // prazo vencido há 12 h

  // ── 4. Cotação ─────────────────────────────────────────────────────────────
  const cotSemCotacao = await Cena.criar('cotação no prazo, sem cotações', 'julia', noPrazo(C) + 6, 'Coletores de dados portáteis', 'Equipamentos para conferência de estoque no galpão',
    [{ descricao: 'Coletor de dados Android com leitor 2D', quantidade: 6, valorUnitarioEstimado: 2100 }]);
  await cotSemCotacao.submeter(noPrazo(C) + 4);
  await cotSemCotacao.aprovarGestor(noPrazo(C));

  const cotComCotacoes = await Cena.criar('cotação no prazo, cotação selecionada', 'bruno', noPrazo(C) + 6, 'Notebooks para novos desenvolvedores', 'Onboarding de 3 desenvolvedores no segundo semestre', [notebook(3)]);
  await cotComCotacoes.submeter(noPrazo(C) + 4);
  await cotComCotacoes.aprovarGestor(noPrazo(C));
  await cotComCotacoes.cotar([
    { h: noPrazo(C) - 2, fornecedor: 'TecnoMais Informática', valor: 18150, prazoDias: 7 },
    { h: noPrazo(C) - 4, fornecedor: 'InfoStore Distribuidora', valor: 17890, prazoDias: 10, obs: 'Garantia on-site de 36 meses.' },
    { h: noPrazo(C) - 6, fornecedor: 'Digital Partners S.A.', valor: 18400, prazoDias: 5 },
  ], 1);

  const cotAtrasada = await Cena.criar('cotação ATRASADA, sem cotação selecionada', 'alice', atrasada(C) + 6, 'Licenças de software de design', 'Renovação anual do pacote de design da equipe',
    [{ descricao: 'Licença de design (all apps, 12 meses)', quantidade: 8, valorUnitarioEstimado: 3290.9 }]);
  await cotAtrasada.submeter(atrasada(C) + 4);
  await cotAtrasada.aprovarGestor(atrasada(C)); // prazo vencido há 12 h
  await cotAtrasada.cotar([
    { h: atrasada(C) - 3, fornecedor: 'Softwarehouse Brasil', valor: 26500, prazoDias: 3 },
    { h: atrasada(C) - 6, fornecedor: 'LicençaFácil Software', valor: 27300, prazoDias: 2 },
  ]);

  // ── 5. Aprovação financeira ────────────────────────────────────────────────
  const finNoPrazo = await Cena.criar('aprovação financeira no prazo', 'fernanda', noPrazo(F) + 64, 'Notebooks para o RH', 'Renovação do parque de equipamentos do RH', [notebook(4)]);
  await finNoPrazo.submeter(noPrazo(F) + 62);
  await finNoPrazo.aprovarGestor(noPrazo(F) + 60);
  await finNoPrazo.cotar([
    { h: noPrazo(F) + 20, fornecedor: 'TecnoMais Informática', valor: 25200, prazoDias: 7 },
    { h: noPrazo(F) + 10, fornecedor: 'InfoStore Distribuidora', valor: 24400, prazoDias: 9 },
  ], 1);
  await finNoPrazo.avancarCotacao(noPrazo(F));

  const finAtrasada = await Cena.criar('aprovação financeira ATRASADA', 'helena', atrasada(F) + 44, 'Estande para feira de negócios', 'Montagem de estande institucional na feira do setor',
    [{ descricao: 'Montagem e desmontagem de estande 36 m²', quantidade: 1, valorUnitarioEstimado: 38000 }]);
  await finAtrasada.submeter(atrasada(F) + 42);
  await finAtrasada.aprovarGestor(atrasada(F) + 40);
  await finAtrasada.cotar([
    { h: atrasada(F) + 20, fornecedor: 'Expo Montagens', valor: 39500, prazoDias: 20 },
    { h: atrasada(F) + 10, fornecedor: 'Eventos Prime', valor: 37800, prazoDias: 25, obs: 'Inclui transporte e seguro.' },
  ], 1);
  await finAtrasada.avancarCotacao(atrasada(F)); // prazo vencido há 12 h

  // ── 6. Concluídas ──────────────────────────────────────────────────────────
  const concluidaFin = await Cena.criar('concluída COM aprovação financeira', 'alice', d(20), 'Servidor de arquivos', 'Substituição do servidor de arquivos corporativo',
    [{ descricao: 'Servidor rack 2U', quantidade: 1, valorUnitarioEstimado: 21500 }]);
  await concluidaFin.submeter(d(20) - 1);
  await concluidaFin.aprovarGestor(d(19, 12));
  await concluidaFin.cotar([
    { h: d(18), fornecedor: 'DataCenter Soluções', valor: 22900, prazoDias: 15 },
    { h: d(17), fornecedor: 'ServTech', valor: 21800, prazoDias: 21 },
  ], 1);
  await concluidaFin.avancarCotacao(d(16));
  await concluidaFin.aprovarFinanceiro(d(15, 6));

  const concluidaDispensa = await Cena.criar('concluída SEM aprovação financeira (dispensa)', 'julia', d(12), 'Luvas e EPIs', 'Reposição trimestral de equipamentos de proteção',
    [{ descricao: 'Luva de segurança (par)', quantidade: 60, valorUnitarioEstimado: 18 }, { descricao: 'Óculos de proteção', quantidade: 30, valorUnitarioEstimado: 22 }]);
  await concluidaDispensa.submeter(d(12) - 1);
  await concluidaDispensa.aprovarGestor(d(11, 14));
  await concluidaDispensa.cotar([
    { h: d(10), fornecedor: 'Segurança Total EPI', valor: 1780, prazoDias: 4 },
    { h: d(9, 12), fornecedor: 'ProtegeMais', valor: 1690, prazoDias: 6 },
  ], 1);
  await concluidaDispensa.avancarCotacao(d(9));

  const concluidaAntiga = await Cena.criar('concluída com aprovação financeira (3 meses atrás)', 'bruno', d(95), 'Licenças de IDE', 'Licenças corporativas de ferramentas de desenvolvimento',
    [{ descricao: 'Licença anual de IDE', quantidade: 10, valorUnitarioEstimado: 1450 }]);
  await concluidaAntiga.submeter(d(95) - 1);
  await concluidaAntiga.aprovarGestor(d(94, 10));
  await concluidaAntiga.cotar([{ h: d(93), fornecedor: 'DevTools Brasil', valor: 14900, prazoDias: 2 }], 0);
  await concluidaAntiga.avancarCotacao(d(92));
  await concluidaAntiga.aprovarFinanceiro(d(91, 5));

  const concluidaMes = await Cena.criar('concluída sem aprovação financeira (2 meses atrás)', 'helena', d(58), 'Brindes institucionais', 'Brindes para ações de relacionamento com clientes',
    [{ descricao: 'Kit caderno + caneta personalizado', quantidade: 200, valorUnitarioEstimado: 14.5 }]);
  await concluidaMes.submeter(d(58) - 2);
  await concluidaMes.aprovarGestor(d(57, 8));
  await concluidaMes.cotar([
    { h: d(56), fornecedor: 'Gráfica Rápida', valor: 2850, prazoDias: 8 },
    { h: d(55, 18), fornecedor: 'Brindes & Cia', valor: 3100, prazoDias: 6 },
  ], 0);
  await concluidaMes.avancarCotacao(d(55));

  // ── 7. Reprovadas ──────────────────────────────────────────────────────────
  const reprovadaGestor = await Cena.criar('reprovada pelo gestor', 'fernanda', d(10), 'Poltronas para sala de descanso', 'Mobiliário para a nova sala de descanso',
    [{ descricao: 'Poltrona reclinável', quantidade: 6, valorUnitarioEstimado: 1800 }]);
  await reprovadaGestor.submeter(d(10) - 1);
  await reprovadaGestor.reprovarGestor(d(9, 4), 'Fora do orçamento do trimestre; reapresentar no próximo ciclo.');

  const reprovadaFin = await Cena.criar('reprovada pelo financeiro', 'helena', d(15), 'Patrocínio de evento', 'Patrocínio cota ouro em evento de marketing digital',
    [{ descricao: 'Cota de patrocínio ouro', quantidade: 1, valorUnitarioEstimado: 45000 }]);
  await reprovadaFin.submeter(d(15) - 1);
  await reprovadaFin.aprovarGestor(d(14, 6));
  await reprovadaFin.cotar([{ h: d(13), fornecedor: 'Organizadora MKT Summit', valor: 46000, prazoDias: 30 }], 0);
  await reprovadaFin.avancarCotacao(d(12));
  await reprovadaFin.reprovarFinanceiro(d(11, 12), 'Retorno esperado não justifica o investimento.');

  // ── 8. Canceladas ──────────────────────────────────────────────────────────
  const canceladaRascunho = await Cena.criar('cancelada em rascunho (pelo solicitante)', 'julia', d(6), 'Empilhadeira usada', 'Compra de empilhadeira para o galpão B',
    [{ descricao: 'Empilhadeira elétrica usada', quantidade: 1, valorUnitarioEstimado: 52000 }]);
  await canceladaRascunho.cancelarPeloSolicitante(d(5, 12), 'Decidido alugar o equipamento.');

  const canceladaGestor = await Cena.criar('cancelada na aprovação do gestor (pelo solicitante)', 'bruno', d(7), 'Teclados mecânicos', 'Teclados para a equipe de desenvolvimento',
    [{ descricao: 'Teclado mecânico', quantidade: 8, valorUnitarioEstimado: 480 }]);
  await canceladaGestor.submeter(d(7) - 1);
  await canceladaGestor.cancelarPeloSolicitante(d(6, 10), 'Pedido duplicado.');

  const canceladaAdmin = await Cena.criar('cancelada na cotação (pelo admin)', 'alice', d(14), 'Switches de rede', 'Troca de switches do andar 3',
    [{ descricao: 'Switch gerenciável 24 portas', quantidade: 3, valorUnitarioEstimado: 3900 }]);
  await canceladaAdmin.submeter(d(14) - 1);
  await canceladaAdmin.aprovarGestor(d(13, 8));
  await canceladaAdmin.cotar([{ h: d(12), fornecedor: 'NetSolutions', valor: 12300, prazoDias: 12 }]);
  await canceladaAdmin.cancelarPorAdmin(d(10), 'Projeto de rede suspenso pela diretoria.');

  log(`✓ ${resultado.solicitacoes.length} solicitações criadas pelos services`);
  return resultado;
}
