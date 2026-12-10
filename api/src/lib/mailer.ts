import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../config/env.js';

export type EmailTransport = Pick<Transporter, 'sendMail'>;

export function criarTransport(env: Env): EmailTransport {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
  });
}
