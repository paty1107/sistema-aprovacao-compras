import type { Perfil } from '../perfis';

export interface UsuarioLogado {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
}

export interface RespostaLogin {
  token: string;
  usuario: UsuarioLogado;
}

/** Formato de erro da API: { erro: { codigo, mensagem, detalhes? } } */
export interface CorpoErroApi {
  erro?: { codigo?: string; mensagem?: string; detalhes?: unknown };
}
