// lib/email/templates/verificationEmailTemplate.ts
// Template transactionnel de vérification de compte — DA Vyzor via le shell
// partagé renderEmailLayout (tables, inline, bouton bulletproof, 600px).
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type VerificationEmailTemplateInput = {
  firstName?: string;
  verificationUrl: string;
};

export function buildVerificationEmailTemplate({
  firstName,
  verificationUrl
}: VerificationEmailTemplateInput): { subject: string; html: string; text: string } {
  const subject = "Confirmez votre compte Vyzor";
  const safeFirstName = escapeHtml(firstName?.trim() || "Bonjour");

  const html = renderEmailLayout({
    title: subject,
    preheader: "Confirmez votre adresse email pour activer votre espace Vyzor.",
    headingHtml: `Activez votre <span style="color:#C5A059;">compte sécurisé</span>`,
    paragraphs: [
      `${safeFirstName}, votre espace Vyzor est presque prêt. Confirmez votre adresse email pour finaliser l'activation.`,
    ],
    cta: { label: "Confirmer mon email", url: verificationUrl },
    notice:
      "Si vous ne voyez pas l'email dans votre boîte principale, vérifiez aussi votre dossier spam / courrier indésirable.",
    fallbackUrl: verificationUrl,
  });

  const text = `${firstName?.trim() || "Bonjour"}, confirmez votre compte Vyzor via ce lien: ${verificationUrl}\n\nSi vous ne trouvez pas l'email, vérifiez aussi votre dossier spam.`;

  return { subject, html, text };
}
