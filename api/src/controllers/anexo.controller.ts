import type { NextFunction, Request, Response } from 'express';
import type { AnexoService } from '../services/anexo.service.js';

export function criarAnexoController(anexoService: AnexoService) {
  return {
    async upload(req: Request, res: Response, next: NextFunction) {
      try {
        const usuario = req.usuario!;
        const id = req.params['id'] as string;

        if (!req.file) {
          res.status(422).json({ erro: { codigo: 'ARQUIVO_AUSENTE', mensagem: 'Nenhum arquivo enviado. Use o campo "arquivo".' } });
          return;
        }

        const result = await anexoService.upload(
          id,
          { buffer: req.file.buffer, originalname: req.file.originalname, size: req.file.size },
          usuario,
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },

    async remover(req: Request, res: Response, next: NextFunction) {
      try {
        const usuario = req.usuario!;
        const id = req.params['id'] as string;
        const anexoId = req.params['anexoId'] as string;
        await anexoService.remover(id, anexoId, usuario);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },

    async download(req: Request, res: Response, next: NextFunction) {
      try {
        const usuario = req.usuario!;
        const id = req.params['id'] as string;
        const anexoId = req.params['anexoId'] as string;
        const { stream, nomeOriginal, mimeType, tamanhoBytes } = await anexoService.download(id, anexoId, usuario);

        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Length', tamanhoBytes);
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(nomeOriginal)}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');

        stream.pipe(res);
        stream.on('error', next);
      } catch (err) {
        next(err);
      }
    },
  };
}
