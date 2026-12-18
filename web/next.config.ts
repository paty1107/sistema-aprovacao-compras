import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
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
