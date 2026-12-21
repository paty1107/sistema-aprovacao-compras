import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { FiltrosListagem } from '../repositories/solicitacao.repository.js';
import { ETAPAS, edicaoSchema, itemSchema, rascunhoSchema, versaoCotacoesSchema } from '@flowdesk/contrato';
import type { SolicitacaoService } from '../services/solicitacao.service.js';


const etapaEnum = z.enum(ETAPAS);

// As regras e mensagens de validação vêm do pacote compartilhado com o front: a mesma definição dos dois lados.
const transicaoSchema = z.object({
  acao: z.enum([
    'SUBMETER', 'CANCELAR', 'DEVOLVER',
    'APROVAR_GESTOR', 'REPROVAR_GESTOR',
    'AVANCAR_COTACAO', 'APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO',
  ]),
  motivo: z.string().optional(),
  comentario: z.string().optional(),
  versaoCotacoes: versaoCotacoesSchema.optional(),
});

export const filtrosQuerySchema = z.object({
  etapa: z.preprocess(
    (v) => (Array.isArray(v) ? v : v !== undefined ? [v] : undefined),
    z.array(etapaEnum).optional(),
  ),
  departamentoId: z.string().uuid().optional(),
  solicitanteId: z.string().uuid().optional(),
  criadoDe: z.coerce.date().optional(),
  criadoAte: z.coerce.date().optional(),
  atrasadas: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  busca: z.string().max(200).optional(),
  aguardandoMinhaAcao: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

const listarQuerySchema = filtrosQuerySchema.extend({
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
  ordenarPor: z.enum(['criadoEm', 'numero', 'valorTotal', 'prazoEtapaAtual']).optional(),
  ordem: z.enum(['asc', 'desc']).optional().default('desc'),
});

export function criarSolicitacaoController(service: SolicitacaoService) {
  return {
    async criar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const dados = rascunhoSchema.parse(req.body);
        const sol = await service.criar(dados, req.usuario!);
        res.status(201).json(sol);
      } catch (err) {
        next(err);
      }
    },

    async atualizar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = req.params['id'] as string;
        const dados = edicaoSchema.parse(req.body);
        res.json(await service.atualizar(id, dados, req.usuario!));
      } catch (err) {
        next(err);
      }
    },

    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parsed = listarQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          res.status(422).json({ codigo: 'PARAMETROS_INVALIDOS', erros: parsed.error.flatten() });
          return;
        }
        const {
          etapa, departamentoId, solicitanteId,
          criadoDe, criadoAte, atrasadas, busca, aguardandoMinhaAcao,
          page, pageSize, ordenarPor, ordem,
        } = parsed.data;

        const filtros: FiltrosListagem = {
          etapa, departamentoId, solicitanteId,
          criadoDe, criadoAte,
          atrasadas: atrasadas ?? false,
          aguardandoMinhaAcao: aguardandoMinhaAcao ?? false,
          busca, page, pageSize, ordenarPor, ordem,
        };

        res.json(await service.listar(filtros, req.usuario!));
      } catch (err) {
        next(err);
      }
    },

    async buscarPorId(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = req.params['id'] as string;
        const sol = await service.buscarPorId(id, req.usuario!);
        res.json(sol);
      } catch (err) {
        next(err);
      }
    },

    async transicionar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = req.params['id'] as string;
        const corpo = transicaoSchema.parse(req.body);
        const sol = await service.transicionar(id, corpo, req.usuario!);
        res.json(sol);
      } catch (err) {
        next(err);
      }
    },

    async adicionarItem(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = req.params['id'] as string;
        const item = itemSchema.parse(req.body);
        const sol = await service.adicionarItem(id, item, req.usuario!);
        res.status(201).json(sol);
      } catch (err) {
        next(err);
      }
    },

    async removerItem(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = req.params['id'] as string;
        const itemId = req.params['itemId'] as string;
        const sol = await service.removerItem(id, itemId, req.usuario!);
        res.json(sol);
      } catch (err) {
        next(err);
      }
    },
  };
}
