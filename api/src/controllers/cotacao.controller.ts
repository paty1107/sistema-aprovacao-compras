import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { CotacaoService } from '../services/cotacao.service.js';

const criarCotacaoSchema = z.object({
  fornecedor: z.string().min(1, 'Fornecedor obrigatório'),
  valorTotal: z.number().positive('Valor deve ser positivo'),
  prazoEntregaDias: z.int().positive('Prazo deve ser positivo'),
  observacao: z.string().optional(),
});

const atualizarCotacaoSchema = z.object({
  fornecedor: z.string().min(1).optional(),
  valorTotal: z.number().positive('Valor deve ser positivo').optional(),
  prazoEntregaDias: z.int().positive('Prazo deve ser positivo').optional(),
  observacao: z.string().optional(),
}).refine((d) => Object.keys(d).length > 0, { message: 'Informe ao menos um campo para atualizar' });

export function criarCotacaoController(service: CotacaoService) {
  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        res.json(await service.listar(req.params['id'] as string));
      } catch (err) {
        next(err);
      }
    },

    async criar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const dados = criarCotacaoSchema.parse(req.body);
        const sol = await service.criar(req.params['id'] as string, dados, req.usuario!);
        res.status(201).json(sol);
      } catch (err) {
        next(err);
      }
    },

    async atualizar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const dados = atualizarCotacaoSchema.parse(req.body);
        const sol = await service.atualizar(
          req.params['id'] as string,
          req.params['cotacaoId'] as string,
          dados,
          req.usuario!,
        );
        res.json(sol);
      } catch (err) {
        next(err);
      }
    },

    async selecionar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const sol = await service.selecionar(
          req.params['id'] as string,
          req.params['cotacaoId'] as string,
          req.usuario!,
        );
        res.json(sol);
      } catch (err) {
        next(err);
      }
    },
  };
}
