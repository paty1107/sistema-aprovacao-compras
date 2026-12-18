/** Endereço da API (somente servidor). Fica à parte de `servidor.ts` para os route handlers não puxarem `next/headers`. */
export const URL_API = process.env.API_URL ?? 'http://localhost:3001';
