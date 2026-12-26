import { Injectable } from "@nestjs/common";
import nodemailer from "nodemailer";
import { loadApiEnv } from "../config/env";
import { createApiLogger } from "../common/logger";

export interface SendMailOptions {
  to: string;
  subject: string;
  title: string;
  bodyHtml: string;
  cta?: { label: string; url: string };
}

@Injectable()
export class MailService {
  private readonly log = createApiLogger("mail");

  private renderTemplate(
    title: string,
    bodyHtml: string,
    cta?: { label: string; url: string }
  ): string {
    return `
    <div style="font-family:Archivo,Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;background:#ffffff;color:#111827;">
      <div style="background:#4F46E5;padding:20px 24px;color:#ffffff;">
        <h1 style="margin:0;font-size:20px;font-weight:700;">Crescent Marketplace</h1>
      </div>
      <div style="padding:24px;line-height:1.6;font-size:15px;">
        <h2 style="margin-top:0;font-size:18px;color:#111827;">${title}</h2>
        ${bodyHtml}
        ${
          cta
            ? `<p style="margin:24px 0 0;"><a href="${cta.url}" style="display:inline-block;background:#4F46E5;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;">${cta.label}</a></p>`
            : ""
        }
      </div>
      <div style="background:#f9fafb;padding:14px 24px;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;">
        &copy; ${new Date().getFullYear()} Crescent Marketplace. Need help? Contact support@crescent.com.
      </div>
    </div>
  `;
  }

  async sendEmail(
    options: SendMailOptions
  ): Promise<{ delivered: boolean; mode: "sandbox" | "smtp" }> {
    const env = loadApiEnv();
    const html = this.renderTemplate(options.title, options.bodyHtml, options.cta);

    if (!env.isSmtpConfigured) {
      if (env.NODE_ENV !== "production") {
        this.log.info(
          { event: "email_sandbox", subject: options.subject },
          `[Email Sandbox] Subject: ${options.subject}`
        );
      }
      return { delivered: false, mode: "sandbox" };
    }

    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });

    await transporter.sendMail({
      from: env.emailFrom,
      to: options.to,
      subject: options.subject,
      html,
    });

    return { delivered: true, mode: "smtp" };
  }
}
