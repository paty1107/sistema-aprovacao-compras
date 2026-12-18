// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { origemConfiavel, type ConfigOrigem } from '@/lib/origem';

const NOME = 'miniature-waffle-q79vgvgp5w95h9xp5';
const DOMINIO = 'app.github.dev';
const PUBLICA = `https://${NOME}-3000.${DOMINIO}`;
const CODESPACES: ConfigOrigem = { codespaceName: NOME, dominioCodespaces: DOMINIO, producao: false };

function req(cabecalhos: Record<string, string>) {
  return new Request('http://localhost:3000/api/auth/login', { method: 'POST', headers: cabecalhos });
}

describe('origemConfiavel — comportamento geral', () => {
  it('sem cabeçalho Origin (curl, testes) é aceito', () => {
    expect(origemConfiavel(req({ host: 'localhost:3000' }), {})).toBe(true);
  });

  it('Origin igual ao Host é aceito', () => {
    expect(origemConfiavel(req({ origin: 'http://localhost:3000', host: 'localhost:3000' }), {})).toBe(true);
  });

  it('proxy comum: Host interno, X-Forwarded-Host público igual ao Origin', () => {
    expect(origemConfiavel(req({ origin: 'https://app.exemplo.com', host: '10.0.0.5:3000', 'x-forwarded-host': 'app.exemplo.com' }), {})).toBe(true);
  });

  it.each([
    'https://site-malicioso.example',
    'http://localhost:9999',
    'null',
    'isto-nao-e-uma-url',
    '',
  ])('origem de outro site (%j) é recusada', (origem) => {
    if (origem === '') return; // cabeçalho vazio = ausente; coberto no primeiro teste
    expect(origemConfiavel(req({ origin: origem, host: 'localhost:3000', 'x-forwarded-host': 'app.exemplo.com' }), {})).toBe(false);
  });

  it('origens extras de ORIGENS_PERMITIDAS (lista, com espaços e barra final)', () => {
    const config = { permitidas: ' https://a.exemplo.com , https://b.exemplo.com/ ' };
    expect(origemConfiavel(req({ origin: 'https://b.exemplo.com', host: 'localhost:3000' }), config)).toBe(true);
    expect(origemConfiavel(req({ origin: 'https://c.exemplo.com', host: 'localhost:3000' }), config)).toBe(false);
  });
});

describe('origemConfiavel — GitHub Codespaces', () => {
  it('REGRESSÃO: o proxy reescreve o Origin para http://localhost:3000 e põe o endereço público em X-Forwarded-Host', () => {
    const r = req({ origin: 'http://localhost:3000', host: 'localhost:3000', 'x-forwarded-host': `${NOME}-3000.${DOMINIO}`, 'x-forwarded-proto': 'https' });
    expect(origemConfiavel(r, {})).toBe(true);
    expect(origemConfiavel(r, CODESPACES)).toBe(true);
  });

  it('Origin público (sem reescrita) é aceito, por X-Forwarded-Host ou pela detecção automática', () => {
    expect(origemConfiavel(req({ origin: PUBLICA, host: 'localhost:3000', 'x-forwarded-host': `${NOME}-3000.${DOMINIO}` }), {})).toBe(true);
    expect(origemConfiavel(req({ origin: PUBLICA, host: 'localhost:3000' }), CODESPACES)).toBe(true);
  });

  it('a detecção automática usa a porta do Host: outra porta ou outro Codespace são recusados', () => {
    expect(origemConfiavel(req({ origin: `https://${NOME}-3001.${DOMINIO}`, host: 'localhost:3000' }), CODESPACES)).toBe(false);
    expect(origemConfiavel(req({ origin: `https://outro-codespace-3000.${DOMINIO}`, host: 'localhost:3000' }), CODESPACES)).toBe(false);
    expect(origemConfiavel(req({ origin: `https://${NOME}-3000.outro-dominio.dev`, host: 'localhost:3000' }), CODESPACES)).toBe(false);
  });

  it('origem maliciosa continua recusada dentro do Codespaces', () => {
    const r = req({ origin: 'https://site-malicioso.example', host: 'localhost:3000', 'x-forwarded-host': `${NOME}-3000.${DOMINIO}` });
    expect(origemConfiavel(r, CODESPACES)).toBe(false);
  });

  it('exige as duas variáveis para a detecção automática', () => {
    const r = req({ origin: PUBLICA, host: 'localhost:3000' });
    expect(origemConfiavel(r, { codespaceName: NOME })).toBe(false);
    expect(origemConfiavel(r, { dominioCodespaces: DOMINIO })).toBe(false);
  });

  it('EM PRODUÇÃO a detecção automática fica desligada (nada é afrouxado)', () => {
    const producao: ConfigOrigem = { ...CODESPACES, producao: true };
    // sem X-Forwarded-Host correspondente, o Origin público do Codespaces NÃO é aceito
    expect(origemConfiavel(req({ origin: PUBLICA, host: 'localhost:3000' }), producao)).toBe(false);
    expect(origemConfiavel(req({ origin: 'https://site-malicioso.example', host: 'localhost:3000' }), producao)).toBe(false);
    // mas o caso legítimo (Origin == Host/X-Forwarded-Host) segue funcionando
    expect(origemConfiavel(req({ origin: 'https://app.exemplo.com', host: 'app.exemplo.com' }), producao)).toBe(true);
  });
});
