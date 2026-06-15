// lib/email/templates/passwordResetEmailTemplate.ts
// Template transactionnel de réinitialisation de mot de passe — DA Vyzor via le
// shell partagé renderEmailLayout (tables, inline, bouton bulletproof, 600px).
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type PasswordResetEmailTemplateInput = {
  firstName?: string;
  resetUrl: string;
};

export function buildPasswordResetEmailTemplate({
  firstName,
  resetUrl
}: PasswordResetEmailTemplateInput): { subject: string; html: string; text: string } {
  const subject = "Réinitialisez votre mot de passe Vyzor";
  const safeFirstName = escapeHtml(firstName?.trim() || "Bonjour");

  const html = renderEmailLayout({
    title: subject,
    preheader: "Définissez un nouveau mot de passe pour votre compte Vyzor.",
    headingHtml: `Réinitialisez votre <span style="color:#C5A059;">mot de passe</span>`,
    paragraphs: [
      `${safeFirstName}, une demande de réinitialisation a été effectuée pour votre compte Vyzor.`,
      "Si c'était bien vous, cliquez sur le bouton ci-dessous pour définir un nouveau mot de passe.",
    ],
    cta: { label: "Réinitialiser mon mot de passe", url: resetUrl },
    notice:
      "Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email. Votre mot de passe restera inchangé.",
    fallbackUrl: resetUrl,
  });

  const text = `${firstName?.trim() || "Bonjour"}, réinitialisez votre mot de passe Vyzor via ce lien: ${resetUrl}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.`;

  return { subject, html, text };
}
