// Lê o JSON do Playwright e destaca os testes instáveis: os que falharam e passaram só na retentativa.
// Escreve um aviso (annotation) por teste, uma tabela no resumo do job e a saída `instaveis=true|false`.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const arquivo = process.argv[2];
if (!arquivo || !existsSync(arquivo)) {
  console.log('Sem resultado.json: nada a resumir.');
  process.exit(0);
}

const relatorio = JSON.parse(readFileSync(arquivo, 'utf8'));
const instaveis = [];

function percorrer(suite, titulos = []) {
  const caminho = suite.title && !suite.title.endsWith('.ts') ? [...titulos, suite.title] : titulos;
  for (const spec of suite.specs ?? []) {
    for (const teste of spec.tests ?? []) {
      if (teste.status === 'flaky') instaveis.push({ nome: [...caminho, spec.title].join(' › '), projeto: teste.projectName, tentativas: teste.results.length, arquivo: spec.file });
    }
  }
  for (const filha of suite.suites ?? []) percorrer(filha, caminho);
}
for (const suite of relatorio.suites ?? []) percorrer(suite);

const saida = (chave, valor) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${chave}=${valor}\n`);
saida('instaveis', instaveis.length > 0);

const { expected = 0, unexpected = 0, flaky = 0, skipped = 0 } = relatorio.stats ?? {};
const linhas = [`## Resultado do E2E`, '', `Passaram: **${expected}** · Instáveis: **${flaky}** · Falharam: **${unexpected}** · Ignorados: **${skipped}**`, ''];

if (instaveis.length === 0) {
  linhas.push('Nenhum teste precisou de retentativa.');
} else {
  linhas.push('### ⚠️ Testes instáveis (passaram só na retentativa)', '', '| Teste | Projeto | Tentativas |', '|---|---|---|');
  for (const t of instaveis) {
    linhas.push(`| ${t.nome} | ${t.projeto} | ${t.tentativas} |`);
    console.log(`::warning file=e2e/tests/${t.arquivo},title=Teste instável::${t.nome} passou só na retentativa (${t.tentativas} tentativas). Veja o trace no artefato e2e-falhas.`);
  }
  linhas.push('', 'O job passou, mas a instabilidade precisa ser investigada: o trace de cada tentativa está no artefato `e2e-falhas`.');
}

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, linhas.join('\n') + '\n');
else console.log(linhas.join('\n'));
