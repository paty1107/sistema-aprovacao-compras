import { Router } from 'express';
import multer, { MulterError } from 'multer';
import { AppError } from '../errors/app-error.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { AnexoService } from '../services/anexo.service.js';
import { criarAnexoController } from '../controllers/anexo.controller.js';

const TAMANHO_MAXIMO = 5 * 1024 * 1024; // 5 MB — coincide com a validação do service

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANHO_MAXIMO, files: 1 },
});

import type { NextFunction, Request, Response } from 'express';

/** Envolve upload.single e converte erros de limite em AppError 422. */
function comUpload(campo: string) {
  const single = upload.single(campo);
  return (req: Request, res: Response, next: NextFunction) => {
    single(req, res, (err) => {
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError(422, 'Arquivo excede o tamanho máximo de 5 MB.', 'TAMANHO_MAXIMO_EXCEDIDO'));
        }
        return next(new AppError(422, 'Erro no processamento do upload.', 'UPLOAD_INVALIDO'));
      }
      next(err);
    });
  };
}

export function criarAnexoRoutes(anexoService: AnexoService): Router {
  const router = Router({ mergeParams: true });
  const ctrl = criarAnexoController(anexoService);

  router.post('/', autenticar, comUpload('arquivo'), ctrl.upload);
  router.delete('/:anexoId', autenticar, ctrl.remover);
  router.get('/:anexoId', autenticar, ctrl.download);

  return router;
}
