import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { FiltrosListagem } from '../repositories/solicitacao.repository.js';
import type { Etapa } from '../generated/prisma/enums.js';
import type { SolicitacaoService } from '../services/solicitacao.service.js';

const ETAPAS_VALIDAS = new Set<string>([
  'RASCUNHO', 'APROVACAO_GESTOR', 'COTACAO', 'APROVACAO_FINANCEIRA',
  'CONCLUIDA', 'REPROVADA', 'CANCELADA',
]);

const itemSchema = z.object({
  descricao: z.string().min(1, 'Descrição obrigatória'),
  quantidade: z.int().positive('Quantidade deve ser positiva'),
  valorUnitarioEstimado: z.number().positive('Valor deve ser positivo'),
});

const criarSchema = z.object({
  titulo: z.string().min(3, 'Título deve ter ao menos 3 caracteres'),
  justificativa: z.string().min(10, 'Justificativa deve ter ao menos 10 caracteres'),
  itens: z.array(itemSchema).min(1, 'Informe ao menos um item'),
});

const transicaoSchema = z.object({
  acao: z.enum([
    'SUBMETER',
    'CANCELAR',
    'DEVOLVER',
    'APROVAR_GESTOR',
    'REPROVAR_GESTOR',
    'AVANCAR_COTACAO',
    'APROVAR_FINANCEIRO',
    'REPROVAR_FINANCEIRO',
  ]),
  motivo: z.string().optional(),
  comentario: z.string().optional(),
});

export function criarSolicitacaoController(service: SolicitacaoService) {
  return {
    async criar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const dados = criarSchema.parse(req.body);
        const sol = await service.criar(dados, req.usuario!);
        res.status(201).json(sol);
      } catch (err) {
        next(err);
      }
    },

    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { etapa, solicitanteId, departamentoId, q, page, pageSize } = req.query;

        const filtros: FiltrosListagem = {};
        if (typeof etapa === 'string' && ETAPAS_VALIDAS.has(etapa)) filtros.etapa = etapa as Etapa;
        if (typeof solicitanteId === 'string') filtros.solicitanteId = solicitanteId;
        if (typeof departamentoId === 'string') filtros.departamentoId = departamentoId;
        if (typeof q === 'string' && q.trim()) filtros.q = q.trim();
        if (typeof page === 'string') filtros.page = Math.max(1, parseInt(page, 10) || 1);
        if (typeof pageSize === 'string') filtros.pageSize = Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20));

        res.json(await service.listar(filtros));
      } catch (err) {
        next(err);
      }
    },

    async buscarPorId(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = req.params['id'] as string;
        const sol = await service.buscarPorId(id);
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
