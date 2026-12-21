/**
 * Dinheiro SEM ponto flutuante.
 *
 * Valores circulam como STRING decimal ("1234.56") entre navegador, API e banco (Decimal), e as contas
 * são feitas em CENTAVOS inteiros. Float não representa 0,10 nem 0,20 com exatidão (0.1 + 0.2 = 0.30000000000000004).
 */

/** Maior valor aceito: cabe em Decimal(12,2) do banco (10 dígitos antes da vírgula). */
export const CENTAVOS_MAXIMO = 999_999_999_999n;

const REGEX_DECIMAL = /^(\d{1,10})(?:\.(\d{1,2}))?$/;

/** Converte "1234.56" (ou o número 1234.56) em centavos (123456n). Devolve null se não for um valor monetário válido. */
export function decimalParaCentavos(valor: string | number): bigint | null {
  const texto = typeof valor === 'number' ? (Number.isFinite(valor) ? String(valor) : '') : valor.trim();
  const m = REGEX_DECIMAL.exec(texto);
  if (!m) return null;
  const reais = BigInt(m[1]!);
  const centavos = BigInt((m[2] ?? '').padEnd(2, '0'));
  return reais * 100n + centavos;
}

/** 123456n → "1234.56" (formato canônico trocado com a API e o banco). */
export function centavosParaDecimal(centavos: bigint): string {
  const negativo = centavos < 0n;
  const abs = negativo ? -centavos : centavos;
  const reais = abs / 100n;
  const resto = (abs % 100n).toString().padStart(2, '0');
  return `${negativo ? '-' : ''}${reais}.${resto}`;
}

/**
 * Interpreta o que a pessoa digita em formato brasileiro: "R$ 1.234,56", "1234,5", "10". Aceita também "1234.56".
 * Devolve centavos ou null quando não dá para entender (letras, mais de 2 casas, vários separadores confusos).
 */
export function digitadoParaCentavos(entrada: string): bigint | null {
  let t = entrada.replace(/R\$/gi, '').replace(/\s/g, '');
  if (t === '') return null;
  if (t.includes(',')) {
    // vírgula é o separador decimal; pontos antes dela são de milhar
    const partes = t.split(',');
    if (partes.length !== 2) return null;
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(partes[0]!)) return null;
    t = `${partes[0]!.replace(/\./g, '')}.${partes[1]!}`;
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, ''); // "1.234" = mil duzentos e trinta e quatro
  }
  return decimalParaCentavos(t);
}

/** Soma de quantidade × valor unitário, em centavos, sem float. */
export function subtotalEmCentavos(quantidade: number, valorUnitario: string | number): bigint | null {
  const unit = decimalParaCentavos(valorUnitario);
  if (unit === null || !Number.isInteger(quantidade)) return null;
  return unit * BigInt(quantidade);
}
