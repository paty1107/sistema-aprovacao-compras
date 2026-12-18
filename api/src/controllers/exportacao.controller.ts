import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { ExportacaoService } from '../services/exportacao.service.js';
import { filtrosQuerySchema } from './solicitacao.controller.js';

const MIME_PDF = 'application/pdf';
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function enviar(res: Response, buffer: Buffer, filename: string, contentType: string): void {
  res.status(200);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'no-store');
  res.end(buffer);
}

export function criarExportacaoController(service: ExportacaoService) {
  return {
    async pdf(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = z.string().uuid().safeParse(req.params['id']);
        if (!id.success) {
          res.status(404).json({ codigo: 'NAO_ENCONTRADO', mensagem: 'Solicitação não encontrada' });
          return;
        }
        const { buffer, filename } = await service.gerarPdf(id.data, req.usuario!);
        enviar(res, buffer, filename, MIME_PDF);
      } catch (err) {
        next(err);
      }
    },

    async excel(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parsed = filtrosQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          res.status(422).json({ codigo: 'PARAMETROS_INVALIDOS', erros: parsed.error.flatten() });
          return;
        }
        const { buffer, filename } = await service.exportarExcel(parsed.data, req.usuario!);
        enviar(res, buffer, filename, MIME_XLSX);
      } catch (err) {
        next(err);
      }
    },
  };
}
