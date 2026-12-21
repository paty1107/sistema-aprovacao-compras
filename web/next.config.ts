import { join } from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Imagem Docker: `NEXT_OUTPUT=standalone` gera .next/standalone (servidor mínimo com só os arquivos que o app usa).
  // Fica condicionado à variável porque `next start` (E2E e desenvolvimento) não funciona com esse modo.
  // outputFileTracingRoot na raiz do monorepo: sem isso o Next não encontra o pacote @flowdesk/contrato.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' as const, outputFileTracingRoot: join(import.meta.dirname, '..') } : {}),
  // Não gerar/atualizar o AGENTS.md automaticamente no `next dev`.
  agentRules: false,
  // Codespaces serve o dev server por um domínio *.app.github.dev; sem isto o Next bloqueia os recursos de desenvolvimento (HMR).
  allowedDevOrigins: ['*.app.github.dev'],
  // Cabeçalhos de segurança básicos; o token nunca é exposto ao JavaScript do navegador.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
