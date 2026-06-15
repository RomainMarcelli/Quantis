// lib/email/templates/invitationEmailTemplate.ts
// Template transactionnel d'invitation cabinet → dirigeant — DA Vyzor via le
// shell partagé renderEmailLayout. Le cabinet a créé le dossier de l'entreprise
// et invite le dirigeant à activer son accès via un lien tokenisé (/activate).
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type InvitationEmailTemplateInput = {
  /** Nom de l'entreprise (Company) invitée. */
  companyName: string;
  /** Lien d'activation tokenisé (absolu) → /activate?token=... */
  activationUrl: string;
  /** Nom du cabinet émetteur (optionnel, pour personnaliser). */
  firmName?: string;
  /** Nombre de jours de validité du lien (par défaut 7). */
  expiresInDays?: number;
};

export function buildInvitationEmailTemplate({
  companyName,
  activationUrl,
  firmName,
  expiresInDays = 7,
}: InvitationEmailTemplateInput): { subject: string; html: string; text: string } {
  const companyPlain = companyName.trim() || "votre entreprise";
  const inviterPlain = firmName?.trim() || "Votre cabinet comptable";
  const safeCompany = escapeHtml(companyPlain);
  const safeInviter = escapeHtml(inviterPlain);
  const subject = `Activez votre accès Vyzor — ${companyPlain}`;

  const html = renderEmailLayout({
    title: subject,
    preheader: `${inviterPlain} vous invite à activer votre accès Vyzor.`,
    headingHtml: `Accédez au cockpit de <span style="color:#C5A059;">${safeCompany}</span>`,
    paragraphs: [
      `${safeInviter} vous invite à activer votre espace Vyzor pour suivre la santé financière de ${safeCompany} : trésorerie, KPIs, simulateur et rapports.`,
      `Vous définirez votre mot de passe à l'étape suivante. Ce lien est valable ${expiresInDays} jours et à usage unique.`,
    ],
    cta: { label: "Activer mon accès", url: activationUrl },
    notice: `Vous recevez cet email car ${safeInviter} a créé un dossier à votre nom sur Vyzor. Si vous n'êtes pas concerné·e, ignorez ce message.`,
    fallbackUrl: activationUrl,
  });

  const text = [
    `Activez votre accès Vyzor — ${companyPlain}`,
    "",
    `${inviterPlain} vous invite à activer votre espace Vyzor pour ${companyPlain}.`,
    "Définissez votre mot de passe et accédez à votre cockpit :",
    activationUrl,
    "",
    `Lien valable ${expiresInDays} jours, à usage unique.`,
  ].join("\n");

  return { subject, html, text };
}
