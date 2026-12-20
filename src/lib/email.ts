import nodemailer from "nodemailer";
import { env } from "./env";

function renderTemplate(title: string, bodyHtml: string, cta?: { label: string; url: string }) {
  return `
    <div style="font-family:Archivo,Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;background:#ffffff;color:#111827;">
      <div style="background:linear-gradient(90deg,#FD2692,#4F46E5);padding:20px 24px;color:#ffffff;">
        <h1 style="margin:0;font-size:20px;font-weight:700;">Crescent Marketplace</h1>
      </div>
      <div style="padding:24px;line-height:1.6;font-size:15px;">
        <h2 style="margin-top:0;font-size:18px;color:#111827;">${title}</h2>
        ${bodyHtml}
        ${
          cta
            ? `<p style="margin:24px 0 0;"><a href="${cta.url}" style="display:inline-block;background:linear-gradient(90deg,#FD2692,#4F46E5);color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;">${cta.label}</a></p>`
            : ""
        }
      </div>
      <div style="background:#f9fafb;padding:14px 24px;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;">
        &copy; ${new Date().getFullYear()} Crescent Marketplace. Need help? Contact support@crescent.com.
      </div>
    </div>
  `;
}

export async function sendEmail(options: {
  to: string;
  subject: string;
  title: string;
  bodyHtml: string;
  cta?: { label: string; url: string };
}) {
  const html = renderTemplate(options.title, options.bodyHtml, options.cta);

  if (!env.isSmtpConfigured) {
    if (env.NODE_ENV !== "production") {
      console.info(`[Email Sandbox] To: ${options.to} | Subject: ${options.subject}`);
    }
    return { delivered: false, mode: "sandbox" as const };
  }

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: env.EMAIL_FROM,
    to: options.to,
    subject: options.subject,
    html,
  });

  return { delivered: true, mode: "smtp" as const };
}
