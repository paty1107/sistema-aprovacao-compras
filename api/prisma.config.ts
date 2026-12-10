import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

config({ quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // `prisma generate` não precisa de banco; por isso não exigimos a variável aqui
    // (a API valida DATABASE_URL na inicialização, em src/config/env.ts).
    url: process.env.DATABASE_URL ?? '',
  },
});
