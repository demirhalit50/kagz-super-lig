import nodemailer from "nodemailer";
import type { AppConfig } from "../config";

/** Gönderilecek e-posta. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * E-posta gönderici (GAME_DESIGN › Teknik notlar › E-posta). Uçlar yalnızca bunu bilir; testler
 * sahte bir gönderici verir. SMTP hesabı ve şifresi yalnızca burada kullanılır.
 */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

type SmtpConfig = Pick<
  AppConfig,
  "SMTP_HOST" | "SMTP_PORT" | "SMTP_USER" | "SMTP_PASS" | "MAIL_FROM"
>;

/** Ortam değişkenlerinden SMTP göndericisi; biri eksikse null (e-posta kapalı). */
export function mailerFromConfig(config: SmtpConfig): Mailer | null {
  const { SMTP_HOST: host, SMTP_PORT: port, SMTP_USER: user, SMTP_PASS: pass } = config;
  const from = config.MAIL_FROM;
  if (!host || !user || !pass || !from) return null;
  const transport = nodemailer.createTransport({
    host,
    port,
    // 465: baştan TLS; 587: STARTTLS (şifrelemesiz bağlantıya izin verilmez).
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(message) {
      await transport.sendMail({ from, ...message });
    },
  };
}

/** HTML'e güvenle yazılacak metin. */
export const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** Uygulamanın göndericisi: testlerin verdiği (null: kapalı) ya da ortam değişkenlerinden. */
export function appMailer(deps: { mailer?: Mailer | null; config: SmtpConfig }): Mailer | null {
  return deps.mailer !== undefined ? deps.mailer : mailerFromConfig(deps.config);
}

/** E-postalardaki bağlantıların sitesi: `WEB_ORIGIN`'deki ilk adres (sondaki `/` olmadan). */
export const siteOrigin = (webOrigin: string) =>
  webOrigin.split(",")[0]!.trim().replace(/\/+$/, "");
