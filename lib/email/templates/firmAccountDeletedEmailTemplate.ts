// lib/email/templates/firmAccountDeletedEmailTemplate.ts
// Template transactionnel : CONFIRMATION AU CABINET de la suppression de SON
// compte Vyzor. Envoyé UNE SEULE FOIS au propriétaire du cabinet (pas un mail
// par espace) : on confirme que son accès a bien été retiré et on récapitule
// l'ensemble des accès/espaces fermés dans ce même email.
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type FirmAccountDeletedEmailTemplateInput = {
  /** Nom du cabinet supprimé (optionnel). */
  firmName?: string;
  /** Noms des espaces/entreprises dont l'accès a été fermé (peut être vide). */
  companyNames: string[];
  /** URL Vyzor (page d'accueil / connexion). */
  appUrl: string;
};

export function buildFirmAccountDeletedEmailTemplate({
  firmName,
  companyNames,
  appUrl,
}: FirmAccountDeletedEmailTemplateInput): { subject: string; html: string; text: string } {
  const firmPlain = firmName?.trim() || "votre cabinet";
  const safeFirm = escapeHtml(firmPlain);
  const subject = "Confirmation — suppression de votre compte cabinet Vyzor";

  // Liste HTML des accès fermés (échappée). Vide → on n'affiche pas de liste.
  const cleanNames = companyNames.map((n) => n.trim()).filter((n) => n.length > 0);
  const listHtml =
    cleanNames.length > 0
      ? `Les accès suivants ont été fermés :<ul style="margin:10px 0 0 0;padding-left:20px;color:#d4d4d8;">${cleanNames
          .map((n) => `<li style="margin:4px 0;">${escapeHtml(n)}</li>`)
          .join("")}</ul>`
      : null;

  const paragraphs = [
    `Nous confirmons la suppression définitive de <strong style="color:#ffffff;">${safeFirm}</strong> sur Vyzor. Votre accès, ainsi que l'ensemble des accès liés à votre cabinet, ont bien été retirés.`,
    ...(listHtml ? [listHtml] : []),
    `Cette action est irréversible : les données associées ont été supprimées conformément à votre demande.`,
  ];

  const html = renderEmailLayout({
    title: subject,
    preheader: `Votre compte cabinet ${firmPlain} et les accès liés ont été supprimés.`,
    headingHtml: `Compte cabinet <span style="color:#C5A059;">supprimé</span>`,
    paragraphs,
    cta: { label: "Ouvrir Vyzor", url: appUrl },
    notice: `Vous recevez cet email pour confirmer la suppression de votre compte. Si vous n'êtes pas à l'origine de cette action, contactez-nous immédiatement.`,
  });

  const text = [
    subject,
    "",
    `Nous confirmons la suppression définitive de ${firmPlain} sur Vyzor.`,
    `Votre accès, ainsi que l'ensemble des accès liés à votre cabinet, ont bien été retirés.`,
    ...(cleanNames.length > 0
      ? ["", "Accès fermés :", ...cleanNames.map((n) => `- ${n}`)]
      : []),
    "",
    "Cette action est irréversible : les données associées ont été supprimées.",
    appUrl,
  ].join("\n");

  return { subject, html, text };
}
