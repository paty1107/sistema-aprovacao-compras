/** Gera um JWT de teste (assinatura falsa: o front nunca a verifica). */
export function jwtDeTeste(payload: { sub?: string; perfil?: string; exp: number }): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'uuid-1', perfil: 'SOLICITANTE', ...payload })}.assinatura`;
}

export const emSegundos = (deslocamentoSegundos: number) => Math.floor(Date.now() / 1000) + deslocamentoSegundos;
