import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { SolicitacaoService } from '../services/solicitacao.service.js';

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

    async listar(_req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const lista = await service.listar();
        res.json(lista);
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
