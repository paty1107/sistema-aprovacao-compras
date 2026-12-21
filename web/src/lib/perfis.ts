export const PERFIS = ['SOLICITANTE', 'GESTOR', 'COMPRAS', 'FINANCEIRO', 'ADMIN'] as const;
export type Perfil = (typeof PERFIS)[number];

export const ROTULO_PERFIL: Record<Perfil, string> = {
  SOLICITANTE: 'Solicitante',
  GESTOR: 'Gestor',
  COMPRAS: 'Compras',
  FINANCEIRO: 'Financeiro',
  ADMIN: 'Administrador',
};

export function ehPerfil(valor: unknown): valor is Perfil {
  return typeof valor === 'string' && (PERFIS as readonly string[]).includes(valor);
}

export interface ItemMenu {
  href: string;
  rotulo: string;
  icone: 'solicitacoes' | 'cotacoes' | 'painel';
  perfis: readonly Perfil[];
}

/** Fonte única de verdade: o menu e a proteção de rotas usam esta mesma lista. */
export const ITENS_MENU: readonly ItemMenu[] = [
  { href: '/solicitacoes', rotulo: 'Solicitações', icone: 'solicitacoes', perfis: PERFIS },
  { href: '/cotacoes', rotulo: 'Cotações', icone: 'cotacoes', perfis: ['COMPRAS'] },
  { href: '/painel', rotulo: 'Painel', icone: 'painel', perfis: ['GESTOR', 'FINANCEIRO', 'ADMIN'] },
];

/**
 * Só COMPRAS, FINANCEIRO e ADMIN enxergam solicitações de mais de um departamento.
 * O solicitante vê só as próprias e o gestor só as do seu departamento: o filtro não teria o que filtrar.
 */
export function perfilVeVariosDepartamentos(perfil: Perfil): boolean {
  return perfil === 'COMPRAS' || perfil === 'FINANCEIRO' || perfil === 'ADMIN';
}

/**
 * Rotas com restrição própria (mais específicas que o item de menu que as contém), barradas já no proxy.
 * Vazia de propósito: /solicitacoes/nova e /solicitacoes/[id]/editar respondem 404 pela própria página
 * (quem não pode usar a tela não "descobre" que ela existe), em vez de redirecionar.
 */
const RESTRICOES_ROTA: readonly { href: string; perfis: readonly Perfil[] }[] = [];

export function itensDoMenu(perfil: Perfil): ItemMenu[] {
  return ITENS_MENU.filter((item) => item.perfis.includes(perfil));
}

/** Rotas fora do menu não têm restrição por perfil (a API continua sendo a autoridade). */
export function rotaPermitida(pathname: string, perfil: Perfil): boolean {
  const restricao = RESTRICOES_ROTA.find((r) => pathname === r.href || pathname.startsWith(`${r.href}/`));
  if (restricao && !restricao.perfis.includes(perfil)) return false;
  const item = ITENS_MENU.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  return item ? item.perfis.includes(perfil) : true;
}
