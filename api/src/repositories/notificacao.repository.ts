import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import type { Etapa, TipoNotificacao } from '../generated/prisma/enums.js';

export interface DestinatariosEvento {
  emails: string[];
  historicoEtapaId: string;
  numero: number;
  titulo: string;
  prazoEtapaAtual: Date | null;
}

export interface SolicitacaoSLA {
  id: string;
  numero: number;
  titulo: string;
  etapaAtual: Etapa;
  prazoEtapaAtual: Date;
  historicoEtapaId: string;
  responsavelEmail: string;
}

export interface ItemResumoGestor {
  solicitanteNome: string;
  numero: number;
  titulo: string;
  etapaAtual: Etapa;
}

export interface ResumoGestor {
  gestorEmail: string;
  gestorNome: string;
  departamentoNome: string;
  pendentes: ItemResumoGestor[];
  atrasadas: ItemResumoGestor[];
  concluidasNaSemana: ItemResumoGestor[];
}

export interface ResumoAdmin {
  pendentes: number;
  atrasadas: number;
  concluidasNaSemana: number;
}

export interface NotificacaoRepository {
  /**
   * Tenta inserir. Retorna true se foi inserido (primeira vez), false se
   * já existia (ON CONFLICT DO NOTHING). Garante que apenas uma instância
   * concorrente envia o e-mail.
   */
  tentarRegistrar(solicitacaoId: string, historicoEtapaId: string, tipo: TipoNotificacao): Promise<boolean>;

  buscarDestinatariosEvento(
    solicitacaoId: string,
    novaEtapa: Etapa,
  ): Promise<DestinatariosEvento | null>;

  buscarParaAlertaSLA(
    agora: Date,
    janela24h: Date,
  ): Promise<{ proximas: SolicitacaoSLA[]; vencidas: SolicitacaoSLA[] }>;

  buscarResumoPorGestor(de: Date, ate: Date): Promise<ResumoGestor[]>;
  buscarResumoAdmin(de: Date, ate: Date): Promise<ResumoAdmin>;
  buscarEmailsAdmin(): Promise<string[]>;
}

const ETAPAS_ATIVAS: Etapa[] = ['APROVACAO_GESTOR', 'COTACAO', 'APROVACAO_FINANCEIRA'];

export function criarNotificacaoRepository(prisma: PrismaClient): NotificacaoRepository {
  return {
    async tentarRegistrar(solicitacaoId, historicoEtapaId, tipo) {
      // Tenta criar o registro; se violar a unique constraint (P2002),
      // o e-mail já foi enviado por outra instância → retorna false.
      try {
        await prisma.notificacaoEnviada.create({
          data: { solicitacaoId, historicoEtapaId, tipo },
        });
        return true;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return false;
        }
        throw err;
      }
    },

    async buscarDestinatariosEvento(solicitacaoId, novaEtapa) {
      const sol = await prisma.solicitacao.findUnique({
        where: { id: solicitacaoId },
        select: {
          id: true,
          numero: true,
          titulo: true,
          prazoEtapaAtual: true,
          solicitante: { select: { email: true } },
          departamento: {
            select: {
              gestor: { select: { email: true } },
            },
          },
          historico: {
            orderBy: { criadoEm: 'desc' },
            take: 1,
            select: { id: true },
          },
        },
      });

      if (!sol || sol.historico.length === 0) return null;

      const historicoEtapaId = sol.historico[0]!.id;
      let emails: string[] = [];
      const numero = sol.numero;
      const titulo = sol.titulo;
      const prazoEtapaAtual = sol.prazoEtapaAtual;

      switch (novaEtapa) {
        case 'APROVACAO_GESTOR': {
          const gestorEmail = sol.departamento.gestor?.email;
          if (gestorEmail) emails = [gestorEmail];
          break;
        }
        case 'COTACAO': {
          const compradores = await prisma.usuario.findMany({
            where: { perfil: 'COMPRAS', ativo: true },
            select: { email: true },
          });
          emails = compradores.map((u) => u.email);
          break;
        }
        case 'APROVACAO_FINANCEIRA': {
          const financeiros = await prisma.usuario.findMany({
            where: { perfil: 'FINANCEIRO', ativo: true },
            select: { email: true },
          });
          emails = financeiros.map((u) => u.email);
          break;
        }
        case 'CONCLUIDA':
        case 'REPROVADA':
        case 'CANCELADA':
        case 'RASCUNHO':
          emails = [sol.solicitante.email];
          break;
        default:
          break;
      }

      return { emails, historicoEtapaId, numero, titulo, prazoEtapaAtual };
    },

    async buscarParaAlertaSLA(agora, janela24h) {
      const candidatas = await prisma.solicitacao.findMany({
        where: {
          etapaAtual: { in: ETAPAS_ATIVAS },
          prazoEtapaAtual: { not: null },
        },
        select: {
          id: true,
          numero: true,
          titulo: true,
          etapaAtual: true,
          prazoEtapaAtual: true,
          departamento: {
            select: { gestor: { select: { email: true } } },
          },
          historico: {
            where: { etapaDestino: { in: ETAPAS_ATIVAS } },
            orderBy: { criadoEm: 'desc' },
            take: 1,
            select: { id: true },
          },
        },
      });

      const proximas: SolicitacaoSLA[] = [];
      const vencidas: SolicitacaoSLA[] = [];

      for (const s of candidatas) {
        const prazo = s.prazoEtapaAtual!;
        const historicoEtapaId = s.historico[0]?.id;
        const responsavelEmail = s.departamento.gestor?.email;
        if (!historicoEtapaId || !responsavelEmail) continue;

        const item: SolicitacaoSLA = {
          id: s.id,
          numero: s.numero,
          titulo: s.titulo,
          etapaAtual: s.etapaAtual,
          prazoEtapaAtual: prazo,
          historicoEtapaId,
          responsavelEmail,
        };

        if (prazo < agora) {
          vencidas.push(item);
        } else if (prazo <= janela24h) {
          proximas.push(item);
        }
      }

      return { proximas, vencidas };
    },

    async buscarResumoPorGestor(de, ate) {
      const gestores = await prisma.usuario.findMany({
        where: { perfil: 'GESTOR', ativo: true },
        select: {
          id: true,
          email: true,
          nome: true,
          departamento: {
            select: {
              nome: true,
              solicitacoes: {
                select: {
                  numero: true,
                  titulo: true,
                  etapaAtual: true,
                  prazoEtapaAtual: true,
                  solicitante: { select: { nome: true } },
                },
              },
            },
          },
        },
      });

      const agora = ate;
      const resumos: ResumoGestor[] = [];

      for (const g of gestores) {
        if (!g.departamento) continue;
        const sols = g.departamento.solicitacoes;

        const pendentes: ItemResumoGestor[] = [];
        const atrasadas: ItemResumoGestor[] = [];
        const concluidasNaSemana: ItemResumoGestor[] = [];

        for (const s of sols) {
          const item: ItemResumoGestor = {
            solicitanteNome: s.solicitante.nome,
            numero: s.numero,
            titulo: s.titulo,
            etapaAtual: s.etapaAtual,
          };
          if (s.etapaAtual === 'CONCLUIDA') {
            concluidasNaSemana.push(item);
          } else if (!['RASCUNHO', 'REPROVADA', 'CANCELADA'].includes(s.etapaAtual)) {
            if (s.prazoEtapaAtual && s.prazoEtapaAtual < agora) {
              atrasadas.push(item);
            } else {
              pendentes.push(item);
            }
          }
        }

        resumos.push({
          gestorEmail: g.email,
          gestorNome: g.nome,
          departamentoNome: g.departamento.nome,
          pendentes,
          atrasadas,
          concluidasNaSemana,
        });
      }

      return resumos;
    },

    async buscarResumoAdmin(de, ate) {
      const agora = ate;
      const [pendentesRaw, atrasadasRaw, concluidasRaw] = await Promise.all([
        prisma.solicitacao.count({ where: { etapaAtual: { in: ETAPAS_ATIVAS } } }),
        prisma.solicitacao.count({
          where: { etapaAtual: { in: ETAPAS_ATIVAS }, prazoEtapaAtual: { lt: agora } },
        }),
        prisma.solicitacao.count({ where: { etapaAtual: 'CONCLUIDA', etapaIniciadaEm: { gte: de, lte: ate } } }),
      ]);
      return { pendentes: pendentesRaw, atrasadas: atrasadasRaw, concluidasNaSemana: concluidasRaw };
    },

    async buscarEmailsAdmin() {
      const admins = await prisma.usuario.findMany({
        where: { perfil: 'ADMIN', ativo: true },
        select: { email: true },
      });
      return admins.map((u) => u.email);
    },
  };
}
