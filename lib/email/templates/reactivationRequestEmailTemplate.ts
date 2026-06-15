// lib/email/templates/reactivationRequestEmailTemplate.ts
// Template transactionnel entreprise → cabinet : DEMANDE DE RÉACTIVATION.
// L'entreprise suspendue clique « Demander la réactivation » (popup in-app) →
// ce mail part au cabinet. Le cabinet réactive depuis son portefeuille (seul
// habilité). On lui rappelle quelle entreprise demande l'accès + un lien direct
// vers le portefeuille.
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type ReactivationRequestEmailTemplateInput = {
  /** Nom de l'entreprise (Company) qui demande la réactivation. */
  companyName: string;
  /** Email du dirigeant demandeur (pour que le cabinet puisse répondre). */
  requesterEmail?: string;
  /** URL du portefeuille cabinet (où réactiver l'accès). */
  portfolioUrl: string;
};

export function buildReactivationRequestEmailTemplate({
  companyName,
  requesterEmail,
  portfolioUrl,
}: ReactivationRequestEmailTemplateInput): { subject: string; html: string; text: string } {
  const companyPlain = companyName.trim() || "Une entreprise";
  const safeCompany = escapeHtml(companyPlain);
  const safeEmail = requesterEmail ? escapeHtml(requesterEmail.trim()) : null;
  const subject = `Demande de réactivation — ${companyPlain}`;

  const html = renderEmailLayout({
    title: subject,
    preheader: `${companyPlain} demande la réactivation de son accès Vyzor.`,
    headingHtml: `<span style="color:#C5A059;">${safeCompany}</span> demande la réactivation de son accès`,
    paragraphs: [
      `Le dirigeant de <strong style="color:#ffffff;">${safeCompany}</strong> vient de demander la réactivation de son accès Vyzor, actuellement suspendu.`,
      safeEmail
        ? `Pour réactiver l'accès, ouvrez votre portefeuille et utilisez l'action « Réactiver l'accès » sur ce dossier. Vous pouvez aussi contacter directement le dirigeant : <a href="mailto:${safeEmail}" style="color:#f4f4f5;">${safeEmail}</a>.`
        : `Pour réactiver l'accès, ouvrez votre portefeuille et utilisez l'action « Réactiver l'accès » sur ce dossier.`,
    ],
    cta: { label: "Ouvrir mon portefeuille", url: portfolioUrl },
    notice: `Seul votre cabinet peut réactiver cet accès. Cette demande a été déclenchée par le dirigeant depuis son espace Vyzor.`,
  });

  const textLines = [
    `Demande de réactivation — ${companyPlain}`,
    "",
    `Le dirigeant de ${companyPlain} demande la réactivation de son accès Vyzor (actuellement suspendu).`,
    "Réactivez l'accès depuis votre portefeuille :",
    portfolioUrl,
  ];
  if (requesterEmail) {
    textLines.push("", `Contact du demandeur : ${requesterEmail.trim()}`);
  }

  return { subject, html, text: textLines.join("\n") };
}
