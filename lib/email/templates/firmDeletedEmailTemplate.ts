// lib/email/templates/firmDeletedEmailTemplate.ts
// Template transactionnel cabinet → entreprise : FERMETURE DÉFINITIVE D'ACCÈS.
// Le cabinet a SUPPRIMÉ son compte Vyzor → l'accès de l'entreprise est
// définitivement fermé et ses données ont été supprimées (irréversible). On
// informe le dirigeant ; aucun bouton d'action (rien à réactiver).
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type FirmDeletedEmailTemplateInput = {
  /** Nom de l'entreprise (Company) dont l'accès est fermé. */
  companyName: string;
  /** URL de connexion (le dirigeant verra le message de fermeture). */
  appUrl: string;
  /** Nom du cabinet supprimé (optionnel, pour personnaliser). */
  firmName?: string;
};

export function buildFirmDeletedEmailTemplate({
  companyName,
  appUrl,
  firmName,
}: FirmDeletedEmailTemplateInput): { subject: string; html: string; text: string } {
  const companyPlain = companyName.trim() || "votre entreprise";
  const firmPlain = firmName?.trim() || "Votre cabinet comptable";
  const safeCompany = escapeHtml(companyPlain);
  const safeFirm = escapeHtml(firmPlain);
  const subject = `Fermeture de votre accès Vyzor — ${companyPlain}`;

  const html = renderEmailLayout({
    title: subject,
    preheader: `${firmPlain} a supprimé son compte. L'accès Vyzor de ${companyPlain} est fermé.`,
    headingHtml: `Accès Vyzor fermé pour <span style="color:#C5A059;">${safeCompany}</span>`,
    paragraphs: [
      `${safeFirm} a supprimé son compte Vyzor. En conséquence, l'accès à l'espace de <strong style="color:#ffffff;">${safeCompany}</strong> est désormais <strong style="color:#ffffff;">définitivement fermé</strong> et les données associées ont été supprimées.`,
      `Cette action est irréversible. Si vous souhaitez continuer à utiliser Vyzor, rapprochez-vous d'un cabinet partenaire ou créez un nouvel espace.`,
    ],
    cta: { label: "Ouvrir Vyzor", url: appUrl },
    notice: `Vous recevez cet email car votre dossier était géré par ${safeFirm} sur Vyzor.`,
  });

  const text = [
    `Fermeture de votre accès Vyzor — ${companyPlain}`,
    "",
    `${firmPlain} a supprimé son compte Vyzor.`,
    `L'accès à l'espace de ${companyPlain} est désormais définitivement fermé et les données associées ont été supprimées.`,
    "Cette action est irréversible.",
    appUrl,
  ].join("\n");

  return { subject, html, text };
}
