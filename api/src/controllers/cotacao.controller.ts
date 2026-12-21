import type { NextFunction, Request, Response } from 'express';
import { corpoAtualizarCotacaoSchema, corpoCotacaoSchema, corpoVersaoSchema } from '@flowdesk/contrato';
import type { CotacaoService } from '../services/cotacao.service.js';

// As regras e mensagens vêm do pacote compartilhado com o front (mesma definição dos dois lados).
export function criarCotacaoController(service: CotacaoService) {
  const ids = (req: Request) => ({ id: req.params['id'] as string, cotacaoId: req.params['cotacaoId'] as string });

  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        res.json(await service.listar(req.params['id'] as string, req.usuario!));
      } catch (err) {
        next(err);
      }
    },

    async criar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { versaoCotacoes, ...dados } = corpoCotacaoSchema.parse(req.body);
        res.status(201).json(await service.criar(req.params['id'] as string, dados, req.usuario!, versaoCotacoes));
      } catch (err) {
        next(err);
      }
    },

    async atualizar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { versaoCotacoes, ...dados } = corpoAtualizarCotacaoSchema.parse(req.body);
        const { id, cotacaoId } = ids(req);
        res.json(await service.atualizar(id, cotacaoId, dados, req.usuario!, versaoCotacoes));
      } catch (err) {
        next(err);
      }
    },

    async remover(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { versaoCotacoes } = corpoVersaoSchema.parse(versaoDaRequisicao(req));
        const { id, cotacaoId } = ids(req);
        await service.remover(id, cotacaoId, req.usuario!, versaoCotacoes);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },

    async selecionar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { versaoCotacoes } = corpoVersaoSchema.parse(req.body ?? {});
        const { id, cotacaoId } = ids(req);
        res.json(await service.selecionar(id, cotacaoId, req.usuario!, versaoCotacoes));
      } catch (err) {
        next(err);
      }
    },
  };
}

/** DELETE pode trazer a versão no corpo ou na query (?versaoCotacoes=3), pois nem todo cliente envia corpo em DELETE. */
function versaoDaRequisicao(req: Request): { versaoCotacoes?: number } {
  const bruta = (req.body as { versaoCotacoes?: unknown } | undefined)?.versaoCotacoes ?? req.query['versaoCotacoes'];
  return bruta === undefined ? {} : { versaoCotacoes: typeof bruta === 'string' && /^\d+$/.test(bruta) ? Number(bruta) : (bruta as number) };
}
