import nodemailer, { Transporter } from "nodemailer";

const setting = (key: string) => process.env[key]?.trim() ?? "";

export const mailFrom = () => setting("MAIL_FROM") || `Staging Spaces <${setting("SMTP_USER")}>`;
/** Who hears about new requests and customer decisions; several addresses may be separated by commas. */
export const adminEmail = () => setting("ADMIN_EMAIL");
export const websiteUrl = () => setting("WEBSITE_URL").replace(/\/+$/, "");
export const dashboardUrl = () => setting("DASHBOARD_URL").replace(/\/+$/, "");

let transport: Transporter | undefined;

/** null when SMTP is not configured; no email is sent then. */
export const getMailTransport = (): Transporter | null => {
  const host = setting("SMTP_HOST");
  const user = setting("SMTP_USER");
  const pass = setting("SMTP_PASSWORD");
  if (!host || !user || !pass) return null;
  if (!transport) {
    const port = Number(setting("SMTP_PORT")) || 587;
    transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      // Never send the password or a message over an unencrypted connection
      requireTLS: port !== 465,
      auth: { user, pass },
      // Someone is waiting for the response, so give up quickly
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    });
  }
  return transport;
};
