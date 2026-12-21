import {
  centavosParaDecimal,
  decimalParaCentavos,
  digitadoParaCentavos,
  envioSchema,
  rascunhoSchema,
  subtotalEmCentavos,
} from '@flowdesk/contrato';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

/**
 * Estado do formulário de solicitação. Tudo o que o usuário digita é TEXTO (quantidade e valor inclusive);
 * a conversão e a validação usam o pacote compartilhado @flowdesk/contrato, as mesmas regras e mensagens da API.
 */
export interface ItemForm {
  /** Identidade estável do item na tela (não vai para a API). */
  chave: string;
  descricao: string;
  quantidade: string;
  /** Como o usuário digita: "1.234,56". */
  valor: string;
}

export interface DadosForm {
  titulo: string;
  justificativa: string;
  itens: ItemForm[];
}

export type CampoItem = 'descricao' | 'quantidade' | 'valor';

export interface ErrosForm {
  titulo?: string;
  justificativa?: string;
  /** Erro da lista (ex.: "Informe ao menos um item"). */
  itens?: string;
  itensCampos: Record<string, Partial<Record<CampoItem, string>>>;
}

export const SEM_ERROS: ErrosForm = { itensCampos: {} };

export function temErros(erros: ErrosForm): boolean {
  return !!erros.titulo || !!erros.justificativa || !!erros.itens || Object.values(erros.itensCampos).some((c) => Object.keys(c).length > 0);
}

/**
 * Chaves dos itens que o USUÁRIO adiciona (só no navegador, depois da hidratação). O contador não pode gerar as chaves
 * dos itens iniciais: o servidor renderiza o HTML com o contador do processo (que sobe a cada requisição) e o navegador
 * hidrata com o contador zerado; as duas chaves seriam diferentes, e o `id` do campo que fica na tela (o do servidor)
 * poderia colidir com o de um item adicionado depois (o rótulo do 2º item passaria a apontar para o campo do 1º).
 */
let contador = 0;
export function novaChave(): string {
  contador += 1;
  return `i${contador}`;
}

/** Chave dos itens iniciais: depende só da posição, então servidor e navegador geram a mesma (prefixo próprio: nunca colide com `novaChave`). */
export const chaveInicial = (posicao: number): string => `s${posicao}`;

export function itemVazio(chave: string = novaChave()): ItemForm {
  return { chave, descricao: '', quantidade: '1', valor: '' };
}

/** 123456n → "1.234,56" (sem o símbolo; o "R$" fica no rótulo do campo). */
export function centavosParaTexto(centavos: bigint): string {
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(centavos) / 100);
}

/** Como o valor aparece depois que o usuário sai do campo: "1234,5" → "1.234,50". Texto inválido fica como está. */
export function normalizarValorDigitado(texto: string): string {
  const c = digitadoParaCentavos(texto);
  return c === null || c <= 0n ? texto : centavosParaTexto(c);
}

export function formatarCentavos(centavos: bigint): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(centavos) / 100);
}

/**
 * Linha "em branco": nada digitado (a quantidade padrão "1" não conta). Ao salvar, essas linhas são ignoradas;
 * no envio elas não contam como item (é preciso ao menos um item válido).
 */
export function itemEmBranco(item: ItemForm): boolean {
  const q = item.quantidade.trim();
  return item.descricao.trim() === '' && item.valor.trim() === '' && (q === '' || q === '1');
}

export function itensPreenchidos(itens: ItemForm[]): ItemForm[] {
  return itens.filter((i) => !itemEmBranco(i));
}

/** Os dados como serão salvos: sem as linhas em branco. */
export function dadosParaSalvar(dados: DadosForm): DadosForm {
  return { ...dados, itens: itensPreenchidos(dados.itens) };
}

export function dadosIniciais(sol?: Pick<SolicitacaoDetalhe, 'titulo' | 'justificativa' | 'itens'>): DadosForm {
  if (!sol) return { titulo: '', justificativa: '', itens: [itemVazio(chaveInicial(0))] };
  return {
    titulo: sol.titulo,
    justificativa: sol.justificativa,
    itens: sol.itens.map((i, posicao) => {
      const c = decimalParaCentavos(i.valorUnitarioEstimado);
      return { chave: chaveInicial(posicao), descricao: i.descricao, quantidade: String(i.quantidade), valor: c === null ? i.valorUnitarioEstimado : centavosParaTexto(c) };
    }),
  };
}

/** Texto digitado → valor que o schema avalia (o texto cru, quando não dá para converter, gera a mensagem de erro). */
export function paraPayload(dados: DadosForm) {
  return {
    titulo: dados.titulo,
    justificativa: dados.justificativa,
    itens: itensPreenchidos(dados.itens).map((i) => {
      const centavos = digitadoParaCentavos(i.valor);
      return {
        descricao: i.descricao,
        quantidade: /^\d+$/.test(i.quantidade.trim()) ? Number(i.quantidade.trim()) : Number.NaN,
        valorUnitarioEstimado: centavos === null ? i.valor : centavosParaDecimal(centavos),
      };
    }),
  };
}

const CAMPO_DA_API: Record<string, CampoItem> = { descricao: 'descricao', quantidade: 'quantidade', valorUnitarioEstimado: 'valor' };

/** Traduz erros `{campo, mensagem}` (do schema ou da API) para os campos da tela. Fica a PRIMEIRA mensagem de cada campo. */
export function errosDeDetalhes(detalhes: { campo: string; mensagem: string }[], dados: DadosForm): ErrosForm {
  const erros: ErrosForm = { itensCampos: {} };
  for (const { campo, mensagem } of detalhes) {
    const partes = campo.split('.');
    if (partes[0] === 'titulo') erros.titulo ??= mensagem;
    else if (partes[0] === 'justificativa') erros.justificativa ??= mensagem;
    else if (partes[0] === 'itens' && partes.length === 1) erros.itens ??= mensagem;
    else if (partes[0] === 'itens' && partes.length === 3) {
      const item = dados.itens[Number(partes[1])];
      const campoItem = CAMPO_DA_API[partes[2]!];
      if (item && campoItem) {
        const c = (erros.itensCampos[item.chave] ??= {});
        c[campoItem] ??= mensagem;
      }
    }
  }
  return erros;
}

export type ModoValidacao = 'rascunho' | 'envio';

export function validar(dados: DadosForm, modo: ModoValidacao): ErrosForm {
  const resultado = (modo === 'envio' ? envioSchema : rascunhoSchema).safeParse(paraPayload(dados));
  if (resultado.success) return { itensCampos: {} };
  return errosDeDetalhes(
    resultado.error.issues.map((i) => ({ campo: i.path.map(String).join('.'), mensagem: i.message })),
    dadosParaSalvar(dados), // os índices do schema valem para a lista SEM as linhas em branco
  );
}

export const ID_ADICIONAR_ITEM = 'adicionar-item';
export const idCampoItem = (chave: string, campo: CampoItem) => `item-${chave}-${campo}`;

/** Id do primeiro campo com erro, na ordem em que aparecem na tela (para levar o foco até ele). */
export function primeiroCampoInvalido(erros: ErrosForm, dados: DadosForm): string | null {
  if (erros.titulo) return 'campo-titulo';
  if (erros.justificativa) return 'campo-justificativa';
  for (const item of dados.itens) {
    const e = erros.itensCampos[item.chave];
    if (!e) continue;
    for (const campo of ['descricao', 'quantidade', 'valor'] as const) if (e[campo]) return idCampoItem(item.chave, campo);
  }
  return erros.itens ? ID_ADICIONAR_ITEM : null;
}

export function subtotalDoItem(item: ItemForm): bigint | null {
  const c = digitadoParaCentavos(item.valor);
  if (c === null || !/^\d+$/.test(item.quantidade.trim())) return null;
  return subtotalEmCentavos(Number(item.quantidade.trim()), centavosParaDecimal(c));
}

/** Total estimado: soma, em centavos, dos itens que já têm quantidade e valor válidos. */
export function totalEstimado(dados: DadosForm): bigint {
  return dados.itens.reduce((acc, i) => acc + (subtotalDoItem(i) ?? 0n), 0n);
}

/** Para comparar "mudou desde o último salvamento" (ignora a chave de tela). */
export function assinatura(dados: DadosForm): string {
  return JSON.stringify([dados.titulo, dados.justificativa, dados.itens.map((i) => [i.descricao, i.quantidade, i.valor])]);
}

// --- anexos: limites e textos vêm do pacote @flowdesk/contrato (os mesmos da API) ---------------------------
export { ANEXO_QUANTIDADE_MAXIMA, MENSAGENS_ANEXO, problemaDoAnexo } from '@flowdesk/contrato';
