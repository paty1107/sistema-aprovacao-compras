import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { rotaNaoEncontrada, tratarErros } from './middlewares/error-handler.js';
import { criarRotas } from './routes/index.js';
import type { AuthService } from './services/auth.service.js';
import type { AnexoService } from './services/anexo.service.js';
import type { CotacaoService } from './services/cotacao.service.js';
import type { DepartamentoService } from './services/departamento.service.js';
import type { ExportacaoService } from './services/exportacao.service.js';
import type { HealthService } from './services/health.service.js';
import type { PainelService } from './services/painel.service.js';
import type { SlaService } from './services/sla.service.js';
import type { SolicitacaoService } from './services/solicitacao.service.js';

/** Serviços injetados na aplicação — nos testes, podem ser substituídos por dublês. */
export interface Dependencias {
  healthService: HealthService;
  authService: AuthService;
  solicitacaoService: SolicitacaoService;
  departamentoService: DepartamentoService;
  cotacaoService: CotacaoService;
  painelService: PainelService;
  anexoService: AnexoService;
  slaService: SlaService;
  exportacaoService: ExportacaoService;
}

export function criarApp(deps: Dependencias): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()) }));
  app.use(express.json({ limit: '1mb' }));
  app.use(
    pinoHttp({
      logger,
      // Health-check é chamado periodicamente por Docker/plataforma; falhas são
      // registradas pelo próprio HealthService.
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      customSuccessMessage: (req, res, tempo) => `${req.method} ${req.url} ${res.statusCode} ${Math.round(tempo)}ms`,
      customErrorMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
      serializers: {
        req: (req: { id: unknown }) => ({ id: req.id }),
        res: () => undefined,
      },
    }),
  );

  app.use('/api', criarRotas(deps));

  app.use(rotaNaoEncontrada);
  app.use(tratarErros);

  return app;
}
