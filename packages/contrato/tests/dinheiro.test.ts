import { describe, expect, it } from 'vitest';
import { centavosParaDecimal, decimalParaCentavos, digitadoParaCentavos, subtotalEmCentavos } from '../src/index.js';

describe('dinheiro sem float', () => {
  it('o problema do float: 0.1 + 0.2 não é 0.3, mas em centavos é exato', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(decimalParaCentavos('0.10')! + decimalParaCentavos('0.20')!).toBe(30n);
    expect(centavosParaDecimal(30n)).toBe('0.30');
  });

  it('decimal ↔ centavos', () => {
    expect(decimalParaCentavos('1234.56')).toBe(123456n);
    expect(decimalParaCentavos('10')).toBe(1000n);
    expect(decimalParaCentavos('10.5')).toBe(1050n);
    expect(decimalParaCentavos(6200)).toBe(620000n);
    expect(centavosParaDecimal(123456n)).toBe('1234.56');
    expect(centavosParaDecimal(5n)).toBe('0.05');
  });

  it.each(['', 'abc', '1,5', '1.234', '1.999', '-1', '1e3', '12345678901', '0.1.2'])('rejeita "%s"', (v) => {
    expect(decimalParaCentavos(v)).toBeNull();
  });

  it('rejeita números com ruído de float, NaN e Infinity', () => {
    expect(decimalParaCentavos(0.1 + 0.2)).toBeNull();
    expect(decimalParaCentavos(NaN)).toBeNull();
    expect(decimalParaCentavos(Infinity)).toBeNull();
  });

  it.each([
    ['R$ 1.234,56', 123456n],
    ['1234,5', 123450n],
    ['1234,56', 123456n],
    ['10', 1000n],
    ['0,99', 99n],
    ['1.234', 123400n], // milhar, não decimal
    ['1234.56', 123456n],
    ['  R$ 45,50 ', 4550n],
  ])('digitado "%s"', (entrada, esperado) => {
    expect(digitadoParaCentavos(entrada)).toBe(esperado);
  });

  it.each(['', 'R$', 'abc', '1,234,56', '1.2.3,4', '10,999', '1,5x', '--1'])('digitado inválido "%s"', (entrada) => {
    expect(digitadoParaCentavos(entrada)).toBeNull();
  });

  it('subtotal em centavos', () => {
    expect(subtotalEmCentavos(3, '6200.00')).toBe(1_860_000n);
    expect(subtotalEmCentavos(10, '45.50')).toBe(45_500n);
    expect(subtotalEmCentavos(3, '0.10')).toBe(30n);
    expect(subtotalEmCentavos(1.5, '1.00')).toBeNull();
  });
});
