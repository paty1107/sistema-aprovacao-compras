/**
 * Testes unitários do módulo de notificações.
 *
 * Sem banco e sem SMTP: todas as dependências são substituídas por dublês
 * controlados em memória.
 */
import { describe, expect, it, vi } from 'vitest';
import type { NotificacaoRepository } from '../src/repositories/notificacao.repository.js';
import type { SolicitacaoRepository } from '../src/repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../src/repositories/usuario.repository.js';
import { criarEmailService } from '../src/services/email.service.js';
import { logger } from '../src/lib/logger.js';
import { criarNotificacaoService } from '../src/services/notificacao.service.js';
import { criarSolicitacaoService } from '../src/services/solicitacao.service.js';
import type { DadosEmail } from '../src/services/email.service.js';
import type { EmailTransport } from '../src/lib/mailer.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

import type { SendMailOptions } from 'nodemailer';

function transporteFake() {
  const enviados: SendMailOptions[] = [];
  const transport: EmailTransport = {
    sendMail: vi.fn(async (opts: SendMailOptions) => {
      enviados.push(opts);
    }) as unknown as EmailTransport['sendMail'],
  };
  return { transport, enviados };
}

function repoFake(opts: {
  inserir?: boolean;
  destinatarios?: { emails: string[]; historicoEtapaId: string; numero: number; titulo: string; prazoEtapaAtual: Date | null };
}): NotificacaoRepository {
  return {
    tentarRegistrar: vi.fn(async () => opts.inserir ?? true),
    buscarDestinatariosEvento: vi.fn(async () => opts.destinatarios ?? null),
    buscarParaAlertaSLA: vi.fn(async () => ({ proximas: [], vencidas: [] })),
    buscarResumoPorGestor: vi.fn(async () => []),
    buscarResumoAdmin: vi.fn(async () => ({ pendentes: 0, atrasadas: 0, concluidasNaSemana: 0 })),
    buscarEmailsAdmin: vi.fn(async () => []),
  };
}

const APP_URL = 'http://localhost:3000';

// ---------------------------------------------------------------------------
// notificacaoService.notificarTransicao
// ---------------------------------------------------------------------------

describe('notificarTransicao', () => {
  it('envia para o gestor quando vai para APROVACAO_GESTOR', async () => {
    const { transport, enviados } = transporteFake();
    const repo = repoFake({
      destinatarios: {
        emails: ['gestor@exemplo.com'],
        historicoEtapaId: 'h1',
        numero: 42,
        titulo: 'Compra de cadeiras',
        prazoEtapaAtual: null,
      },
    });
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const svc = criarNotificacaoService(repo, emailSvc);

    await svc.notificarTransicao('sol-1', 'APROVACAO_GESTOR', APP_URL);

    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.to).toContain('gestor@exemplo.com');
  });

  it('envia para todos os usuários COMPRAS quando vai para COTACAO', async () => {
    const { transport, enviados } = transporteFake();
    const repo = repoFake({
      destinatarios: {
        emails: ['compras1@exemplo.com', 'compras2@exemplo.com'],
        historicoEtapaId: 'h2',
        numero: 7,
        titulo: 'Material de escritório',
        prazoEtapaAtual: null,
      },
    });
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const svc = criarNotificacaoService(repo, emailSvc);

    await svc.notificarTransicao('sol-2', 'COTACAO', APP_URL);

    expect(enviados).toHaveLength(1);
    expect(Array.isArray(enviados[0]!.to) ? enviados[0]!.to : []).toEqual(
      expect.arrayContaining(['compras1@exemplo.com', 'compras2@exemplo.com']),
    );
  });

  it('envia para o solicitante quando CONCLUIDA', async () => {
    const { transport, enviados } = transporteFake();
    const repo = repoFake({
      destinatarios: {
        emails: ['solicitante@exemplo.com'],
        historicoEtapaId: 'h3',
        numero: 99,
        titulo: 'Notebook',
        prazoEtapaAtual: null,
      },
    });
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const svc = criarNotificacaoService(repo, emailSvc);

    await svc.notificarTransicao('sol-3', 'CONCLUIDA', APP_URL);

    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.to).toContain('solicitante@exemplo.com');
  });

  it('não envia se já existe registro (tentarRegistrar = false)', async () => {
    const { transport, enviados } = transporteFake();
    const repo = repoFake({
      inserir: false,
      destinatarios: {
        emails: ['alguem@exemplo.com'],
        historicoEtapaId: 'h4',
        numero: 1,
        titulo: 'X',
        prazoEtapaAtual: null,
      },
    });
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const svc = criarNotificacaoService(repo, emailSvc);

    await svc.notificarTransicao('sol-4', 'APROVACAO_GESTOR', APP_URL);

    expect(enviados).toHaveLength(0);
  });

  it('não envia quando não há destinatários', async () => {
    const { transport, enviados } = transporteFake();
    const repo = repoFake({ destinatarios: undefined });
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const svc = criarNotificacaoService(repo, emailSvc);

    await svc.notificarTransicao('sol-5', 'APROVACAO_GESTOR', APP_URL);

    expect(enviados).toHaveLength(0);
  });

  it('falha no SMTP não lança exceção (fire-and-forget)', async () => {
    const transport: EmailTransport = {
      sendMail: vi.fn(async () => { throw new Error('SMTP indisponível'); }),
    };
    const repo = repoFake({
      destinatarios: {
        emails: ['x@exemplo.com'],
        historicoEtapaId: 'h5',
        numero: 1,
        titulo: 'Y',
        prazoEtapaAtual: null,
      },
    });
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const svc = criarNotificacaoService(repo, emailSvc);

    await expect(svc.notificarTransicao('sol-6', 'COTACAO', APP_URL)).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// email.service — escaping de conteúdo do usuário
// ---------------------------------------------------------------------------

describe('emailService — escaping', () => {
  it('título com <script> aparece escapado no HTML', async () => {
    const { transport, enviados } = transporteFake();
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');

    const dados: DadosEmail = {
      numero: 1,
      titulo: '<script>alert(1)</script>',
      etapa: 'COTACAO',
      prazo: null,
      linkSolicitacao: 'http://localhost:3000/solicitacoes/1',
    };

    await emailSvc.enviarEventoTransicao(['x@e.com'], dados);

    // HTML: conteúdo escapado
    expect(enviados[0]!.html).not.toContain('<script>');
    expect(enviados[0]!.html).toContain('&lt;script&gt;');
    // Texto puro: conteúdo original (sem entidades HTML)
    expect(enviados[0]!.text).toContain('<script>alert(1)</script>');
  });

  it('motivo com HTML especial é escapado no HTML', async () => {
    const { transport, enviados } = transporteFake();
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');

    const dados: DadosEmail = {
      numero: 2,
      titulo: 'Normal',
      etapa: 'REPROVADA',
      prazo: null,
      linkSolicitacao: 'http://localhost:3000/solicitacoes/2',
      motivo: '<b>Motivo</b> & outros',
    };

    await emailSvc.enviarEventoTransicao(['x@e.com'], dados);

    expect(enviados[0]!.html).toContain('&lt;b&gt;Motivo&lt;/b&gt; &amp; outros');
    expect(enviados[0]!.html).not.toContain('<b>Motivo</b>');
  });

  it('versão text/plain não contém tags HTML', async () => {
    const { transport, enviados } = transporteFake();
    const emailSvc = criarEmailService(transport, 'nao-responda@flowdesk.local');

    await emailSvc.enviarEventoTransicao(['x@e.com'], {
      numero: 3,
      titulo: 'Teste',
      etapa: 'APROVACAO_GESTOR',
      prazo: null,
      linkSolicitacao: 'http://localhost:3000/solicitacoes/3',
    });

    expect(enviados[0]!.text).not.toMatch(/<[^>]+>/);
  });
});

// ---------------------------------------------------------------------------
// .catch() no call site do fire-and-forget
// ---------------------------------------------------------------------------

describe('fire-and-forget — .catch() no call site', () => {
  /**
   * Garante que se notificarTransicao rejeitar (cenário extremo: bug interno,
   * logger.error lançando, mock sem try-catch etc.) a rejeição NÃO vira
   * unhandledRejection — o .catch() no setImmediate registra no log e encerra.
   */
  it('rejeição de notificarTransicao é capturada pelo .catch() e não é unhandledRejection', async () => {
    const logErrorSpy = vi.spyOn(logger, 'error');

    const notificacaoServiceQueRejeita = {
      notificarTransicao: vi.fn().mockRejectedValue(new Error('falha catastrófica no notificador')),
    };

    const solicitacaoRepoMock: SolicitacaoRepository = {
      criar: vi.fn(),
      atualizarRascunho: vi.fn(),
      buscarComDetalhes: vi.fn(),
      existeVisivel: vi.fn().mockResolvedValue(true),
      listar: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 } }),
      listarParaExport: vi.fn().mockResolvedValue([]),
      buscarParaTransicao: vi.fn().mockResolvedValue({
        etapaAtual: 'RASCUNHO' as const,
        solicitanteId: 'alice',
        departamento: { gestorId: 'bob' },
        _count: { itens: 1 },
        cotacoes: [],
      }),
      transicionar: vi.fn().mockResolvedValue({
        etapaAtual: 'APROVACAO_GESTOR',
        solicitanteId: 'alice',
        departamento: { gestorId: 'bob' },
        itens: [{}],
        cotacoes: [],
        historico: [],
      }),
      buscarLimiteDispensa: vi.fn().mockResolvedValue(5000),
      adicionarItem: vi.fn(),
      removerItem: vi.fn(),
      contarItens: vi.fn(),
      buscarItemDaSolicitacao: vi.fn(),
    };

    const usuarioRepoMock: UsuarioRepository = {
      buscarPorEmail: vi.fn(),
      buscarPorId: vi.fn(),
    };

    const service = criarSolicitacaoService(
      solicitacaoRepoMock,
      usuarioRepoMock,
      notificacaoServiceQueRejeita,
      'http://localhost',
    );

    // A transição deve resolver normalmente (fire-and-forget não bloqueia)
    const resultado = await service.transicionar(
      'sol-id',
      { acao: 'SUBMETER' },
      { id: 'alice', perfil: 'SOLICITANTE' },
    );
    expect(resultado).toBeDefined();

    // Aguarda o setImmediate do fire-and-forget disparar e rejeitar
    await new Promise<void>((resolve) => setImmediate(resolve));

    // O .catch() capturou a rejeição e chamou logger.error
    expect(logErrorSpy).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      expect.stringContaining('fire-and-forget'),
    );

    logErrorSpy.mockRestore();
  });
});
