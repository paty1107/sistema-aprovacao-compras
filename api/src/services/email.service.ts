import type { Etapa } from '../generated/prisma/enums.js';
import type { EmailTransport } from '../lib/mailer.js';

export interface DadosEmail {
  numero: number;
  titulo: string;
  etapa: Etapa;
  prazo: Date | null;
  linkSolicitacao: string;
  motivo?: string;
  comentario?: string;
}

export interface EmailService {
  enviarEventoTransicao(destinatarios: string[], dados: DadosEmail): Promise<void>;
  enviarAlertaPrazoProximo(destinatarios: string[], dados: DadosEmail): Promise<void>;
  enviarAlertaPrazoEstourado(destinatarios: string[], dados: DadosEmail): Promise<void>;
  enviarResumoSemanal(destinatario: string, assunto: string, corpo: string): Promise<void>;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatarPrazo(prazo: Date | null): string {
  if (!prazo) return 'sem prazo definido';
  return prazo.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function labelEtapa(etapa: Etapa): string {
  const labels: Record<Etapa, string> = {
    RASCUNHO: 'Rascunho',
    APROVACAO_GESTOR: 'Aguardando aprovação do gestor',
    COTACAO: 'Em cotação',
    APROVACAO_FINANCEIRA: 'Aguardando aprovação financeira',
    CONCLUIDA: 'Concluída',
    REPROVADA: 'Reprovada',
    CANCELADA: 'Cancelada',
  };
  return labels[etapa] ?? etapa;
}

function layoutHtml(titulo: string, corpo: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><title>${esc(titulo)}</title></head>
<body style="font-family:sans-serif;color:#333;max-width:600px;margin:auto;padding:24px">
<h2 style="color:#1a56db">FlowDesk</h2>
${corpo}
<hr style="margin-top:32px">
<p style="font-size:12px;color:#888">Este é um e-mail automático — não responda.</p>
</body>
</html>`;
}

function corpoTransicao(d: DadosEmail): { html: string; text: string } {
  const linhaMotivo = d.motivo
    ? `<p><strong>Motivo:</strong> ${esc(d.motivo)}</p>`
    : '';
  const linhaComentario = d.comentario
    ? `<p><strong>Comentário:</strong> ${esc(d.comentario)}</p>`
    : '';
  const html = layoutHtml(`Solicitação #${d.numero} — ${labelEtapa(d.etapa)}`, `
<p>A solicitação abaixo foi atualizada.</p>
<table style="border-collapse:collapse;width:100%">
  <tr><td style="padding:4px 8px"><strong>Número</strong></td><td>#${d.numero}</td></tr>
  <tr><td style="padding:4px 8px"><strong>Título</strong></td><td>${esc(d.titulo)}</td></tr>
  <tr><td style="padding:4px 8px"><strong>Etapa atual</strong></td><td>${esc(labelEtapa(d.etapa))}</td></tr>
  <tr><td style="padding:4px 8px"><strong>Prazo</strong></td><td>${esc(formatarPrazo(d.prazo))}</td></tr>
</table>
${linhaMotivo}${linhaComentario}
<p><a href="${esc(d.linkSolicitacao)}">Ver solicitação</a></p>`);
  const text = [
    `Solicitação #${d.numero} — ${labelEtapa(d.etapa)}`,
    `Título: ${d.titulo}`,
    `Prazo: ${formatarPrazo(d.prazo)}`,
    d.motivo ? `Motivo: ${d.motivo}` : '',
    d.comentario ? `Comentário: ${d.comentario}` : '',
    `Link: ${d.linkSolicitacao}`,
  ]
    .filter(Boolean)
    .join('\n');
  return { html, text };
}

function corpoAlerta(tipo: 'PROXIMO' | 'ESTOURADO', d: DadosEmail): { html: string; text: string } {
  const descricao =
    tipo === 'PROXIMO'
      ? 'O prazo desta solicitação vence em menos de 24 horas.'
      : 'O prazo desta solicitação <strong>venceu</strong>.';
  const html = layoutHtml(`⚠ Prazo ${tipo === 'PROXIMO' ? 'próximo' : 'vencido'} — #${d.numero}`, `
<p>${descricao}</p>
<table style="border-collapse:collapse;width:100%">
  <tr><td style="padding:4px 8px"><strong>Número</strong></td><td>#${d.numero}</td></tr>
  <tr><td style="padding:4px 8px"><strong>Título</strong></td><td>${esc(d.titulo)}</td></tr>
  <tr><td style="padding:4px 8px"><strong>Etapa</strong></td><td>${esc(labelEtapa(d.etapa))}</td></tr>
  <tr><td style="padding:4px 8px"><strong>Prazo</strong></td><td>${esc(formatarPrazo(d.prazo))}</td></tr>
</table>
<p><a href="${esc(d.linkSolicitacao)}">Acessar agora</a></p>`);
  const text = [
    tipo === 'PROXIMO' ? `PRAZO PRÓXIMO — #${d.numero}` : `PRAZO VENCIDO — #${d.numero}`,
    `Título: ${d.titulo}`,
    `Etapa: ${labelEtapa(d.etapa)}`,
    `Prazo: ${formatarPrazo(d.prazo)}`,
    `Link: ${d.linkSolicitacao}`,
  ].join('\n');
  return { html, text };
}

export function criarEmailService(transport: EmailTransport, from: string): EmailService {
  async function enviar(to: string[], subject: string, html: string, text: string): Promise<void> {
    if (to.length === 0) return;
    await transport.sendMail({ from, to, subject, html, text });
  }

  return {
    async enviarEventoTransicao(destinatarios, dados) {
      const { html, text } = corpoTransicao(dados);
      await enviar(
        destinatarios,
        `[FlowDesk] Solicitação #${dados.numero} — ${labelEtapa(dados.etapa)}`,
        html,
        text,
      );
    },

    async enviarAlertaPrazoProximo(destinatarios, dados) {
      const { html, text } = corpoAlerta('PROXIMO', dados);
      await enviar(destinatarios, `[FlowDesk] ⚠ Prazo próximo — #${dados.numero}`, html, text);
    },

    async enviarAlertaPrazoEstourado(destinatarios, dados) {
      const { html, text } = corpoAlerta('ESTOURADO', dados);
      await enviar(destinatarios, `[FlowDesk] 🔴 Prazo vencido — #${dados.numero}`, html, text);
    },

    async enviarResumoSemanal(destinatario, assunto, corpo) {
      const html = layoutHtml(assunto, `<pre style="font-family:sans-serif">${esc(corpo)}</pre>`);
      await enviar([destinatario], assunto, html, corpo);
    },
  };
}
