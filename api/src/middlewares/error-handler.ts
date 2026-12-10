import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/app-error.js';
import { logger } from '../lib/logger.js';

export const rotaNaoEncontrada: RequestHandler = (req, res) => {
  res.status(404).json({
    erro: { codigo: 'ROTA_NAO_ENCONTRADA', mensagem: `Rota ${req.method} ${req.path} não encontrada` },
  });
};

// O Express identifica middlewares de erro pela aridade (4 parâmetros).
export const tratarErros: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      erro: { codigo: err.codigo, mensagem: err.message, detalhes: err.detalhes },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      erro: {
        codigo: 'VALIDACAO',
        mensagem: 'Dados inválidos',
        detalhes: err.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
      },
    });
    return;
  }

  // JSON malformado no corpo da requisição (lançado pelo express.json()).
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ erro: { codigo: 'JSON_INVALIDO', mensagem: 'Corpo da requisição não é um JSON válido' } });
    return;
  }

  logger.error({ err }, 'Erro não tratado');
  res.status(500).json({ erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor' } });
};
