import { NextResponse } from 'next/server';
import { origemConfiavel } from '@/lib/origem';
import { COOKIE_TOKEN, opcoesCookieSessao } from '@/lib/sessao';

export async function POST(request: Request) {
  if (!origemConfiavel(request)) {
    return NextResponse.json({ mensagem: 'Origem não permitida.' }, { status: 403 });
  }
  const resposta = new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  // maxAge 0 com os mesmos atributos do cookie original apaga o cookie no navegador.
  resposta.cookies.set(COOKIE_TOKEN, '', { ...opcoesCookieSessao(), maxAge: 0 });
  return resposta;
}
