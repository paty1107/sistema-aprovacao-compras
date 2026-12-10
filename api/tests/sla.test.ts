/**
 * Testes unitários do SlaService.
 *
 * "agora" é injetado explicitamente em cada chamada, permitindo testar
 * sem esperar o relógio real. Os jobs de cron ficam desligados (NODE_ENV=test).
 */
import { describe, expect, it, vi } from 'vitest';
import type { NotificacaoRepository, SolicitacaoSLA, ResumoGestor, ResumoAdmin } from '../src/repositories/notificacao.repository.js';
import type { EmailService } from '../src/services/email.service.js';
import { criarSlaService } from '../src/services/sla.service.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const APP_URL = 'http://localhost:3000';
const AGORA = new Date('2026-12-10T10:00:00Z');

function solicitacaoSLA(overrides: Partial<SolicitacaoSLA> = {}): SolicitacaoSLA {
  return {
    id: 'sol-1',
    numero: 1,
    titulo: 'Compra de cadeiras',
    etapaAtual: 'APROVACAO_GESTOR',
    prazoEtapaAtual: new Date(AGORA.getTime() + 12 * 3_600_000), // 12 h à frente
    historicoEtapaId: 'h1',
    responsavelEmail: 'gestor@exemplo.com',
    ...overrides,
  };
}

function emailServiceFake() {
  const enviados: { metodo: string; destinatarios: string[]; numero: number }[] = [];
  const svc: EmailService = {
    enviarEventoTransicao: vi.fn(async (d, dados) => { enviados.push({ metodo: 'transicao', destinatarios: d, numero: dados.numero }); }),
    enviarAlertaPrazoProximo: vi.fn(async (d, dados) => { enviados.push({ metodo: 'proximo', destinatarios: d, numero: dados.numero }); }),
    enviarAlertaPrazoEstourado: vi.fn(async (d, dados) => { enviados.push({ metodo: 'estourado', destinatarios: d, numero: dados.numero }); }),
    enviarResumoSemanal: vi.fn(async (d) => { enviados.push({ metodo: 'resumo', destinatarios: [d], numero: -1 }); }),
  };
  return { svc, enviados };
}

function repoFake(opts: {
  proximas?: SolicitacaoSLA[];
  vencidas?: SolicitacaoSLA[];
  inserir?: boolean;
  gestores?: ResumoGestor[];
  admin?: ResumoAdmin;
  admins?: string[];
}): NotificacaoRepository {
  return {
    tentarRegistrar: vi.fn(async () => opts.inserir ?? true),
    buscarDestinatariosEvento: vi.fn(async () => null),
    buscarParaAlertaSLA: vi.fn(async () => ({
      proximas: opts.proximas ?? [],
      vencidas: opts.vencidas ?? [],
    })),
    buscarResumoPorGestor: vi.fn(async () => opts.gestores ?? []),
    buscarResumoAdmin: vi.fn(async () => opts.admin ?? { pendentes: 0, atrasadas: 0, concluidasNaSemana: 0 }),
    buscarEmailsAdmin: vi.fn(async () => opts.admins ?? []),
  };
}

// ---------------------------------------------------------------------------
// executarJobSLA
// ---------------------------------------------------------------------------

describe('executarJobSLA — alerta de prazo próximo', () => {
  it('envia alerta quando há solicitação com prazo em < 24 h', async () => {
    const { svc: emailSvc, enviados } = emailServiceFake();
    const sol = solicitacaoSLA(); // prazo 12 h à frente
    const repo = repoFake({ proximas: [sol] });
    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await slaService.executarJobSLA(AGORA);

    expect(enviados.filter((e) => e.metodo === 'proximo')).toHaveLength(1);
    expect(enviados[0]!.destinatarios).toContain('gestor@exemplo.com');
  });

  it('não reenvia se tentarRegistrar retorna false (já enviado)', async () => {
    const { svc: emailSvc, enviados } = emailServiceFake();
    const sol = solicitacaoSLA();
    const repo = repoFake({ proximas: [sol], inserir: false });
    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await slaService.executarJobSLA(AGORA);
    await slaService.executarJobSLA(AGORA); // 2ª execução

    expect(enviados.filter((e) => e.metodo === 'proximo')).toHaveLength(0);
  });

  it('envia alerta para prazo vencido', async () => {
    const { svc: emailSvc, enviados } = emailServiceFake();
    const sol = solicitacaoSLA({ prazoEtapaAtual: new Date(AGORA.getTime() - 1000) });
    const repo = repoFake({ vencidas: [sol] });
    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await slaService.executarJobSLA(AGORA);

    expect(enviados.filter((e) => e.metodo === 'estourado')).toHaveLength(1);
  });

  it('prazo vencido enviado uma única vez mesmo rodando o job 2 vezes', async () => {
    const { svc: emailSvc, enviados } = emailServiceFake();
    const sol = solicitacaoSLA({ prazoEtapaAtual: new Date(AGORA.getTime() - 3600_000) });

    // Simula o comportamento real: 1ª chamada insere, 2ª falha por conflito
    let primeiraVez = true;
    const repo: NotificacaoRepository = {
      ...repoFake({ vencidas: [sol] }),
      tentarRegistrar: vi.fn(async () => {
        if (primeiraVez) { primeiraVez = false; return true; }
        return false;
      }),
    };

    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await slaService.executarJobSLA(AGORA);
    await slaService.executarJobSLA(AGORA);

    expect(enviados.filter((e) => e.metodo === 'estourado')).toHaveLength(1);
  });

  it('falha no SMTP não impede o processamento das demais solicitações', async () => {
    const emailSvc: EmailService = {
      enviarEventoTransicao: vi.fn(),
      enviarAlertaPrazoProximo: vi.fn(async () => { throw new Error('SMTP indisponível'); }),
      enviarAlertaPrazoEstourado: vi.fn(),
      enviarResumoSemanal: vi.fn(),
    };

    const sol1 = solicitacaoSLA({ id: 'sol-1', numero: 1 });
    const sol2 = solicitacaoSLA({ id: 'sol-2', numero: 2 });
    const repo = repoFake({ proximas: [sol1, sol2] });
    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await expect(slaService.executarJobSLA(AGORA)).resolves.toBeUndefined();
    expect(emailSvc.enviarAlertaPrazoProximo).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// executarResumoSemanal
// ---------------------------------------------------------------------------

describe('executarResumoSemanal', () => {
  it('envia resumo para cada gestor com os números corretos', async () => {
    const { svc: emailSvc, enviados } = emailServiceFake();
    const gestores: ResumoGestor[] = [
      {
        gestorEmail: 'gestor1@exemplo.com',
        gestorNome: 'Bob',
        departamentoNome: 'TI',
        pendentes: [
          { solicitanteNome: 'Alice', numero: 1, titulo: 'Monitor', etapaAtual: 'APROVACAO_GESTOR' },
          { solicitanteNome: 'Alice', numero: 2, titulo: 'Teclado', etapaAtual: 'COTACAO' },
        ],
        atrasadas: [{ solicitanteNome: 'Carol', numero: 3, titulo: 'Mouse', etapaAtual: 'APROVACAO_GESTOR' }],
        concluidasNaSemana: [{ solicitanteNome: 'Dan', numero: 4, titulo: 'Cadeira', etapaAtual: 'CONCLUIDA' }],
      },
    ];
    const repo = repoFake({
      gestores,
      admin: { pendentes: 10, atrasadas: 2, concluidasNaSemana: 5 },
      admins: ['admin@exemplo.com'],
    });
    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await slaService.executarResumoSemanal(AGORA);

    const resumos = enviados.filter((e) => e.metodo === 'resumo');
    // 1 gestor + 1 admin
    expect(resumos).toHaveLength(2);
    expect(resumos.map((r) => r.destinatarios[0])).toContain('gestor1@exemplo.com');
    expect(resumos.map((r) => r.destinatarios[0])).toContain('admin@exemplo.com');
  });

  it('o corpo do resumo do gestor contém as contagens corretas', async () => {
    const corpos: string[] = [];
    const emailSvc: EmailService = {
      enviarEventoTransicao: vi.fn(),
      enviarAlertaPrazoProximo: vi.fn(),
      enviarAlertaPrazoEstourado: vi.fn(),
      enviarResumoSemanal: vi.fn(async (_dest, _assunto, corpo) => { corpos.push(corpo); }),
    };

    const gestores: ResumoGestor[] = [
      {
        gestorEmail: 'g@ex.com',
        gestorNome: 'G',
        departamentoNome: 'TI',
        pendentes: Array.from({ length: 3 }, (_, i) => ({ solicitanteNome: 'A', numero: i + 1, titulo: `S${i}`, etapaAtual: 'COTACAO' as const })),
        atrasadas: Array.from({ length: 2 }, (_, i) => ({ solicitanteNome: 'B', numero: i + 10, titulo: `A${i}`, etapaAtual: 'APROVACAO_GESTOR' as const })),
        concluidasNaSemana: [{ solicitanteNome: 'C', numero: 20, titulo: 'OK', etapaAtual: 'CONCLUIDA' as const }],
      },
    ];

    const repo = repoFake({ gestores, admins: [] });
    const slaService = criarSlaService(repo, emailSvc, APP_URL);

    await slaService.executarResumoSemanal(AGORA);

    expect(corpos[0]).toContain('Pendentes: 3');
    expect(corpos[0]).toContain('Atrasadas: 2');
    expect(corpos[0]).toContain('Concluídas na semana: 1');
  });
});
