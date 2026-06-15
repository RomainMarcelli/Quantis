// lib/email/templates/suspensionEmailTemplate.ts
// Template transactionnel cabinet → entreprise : NOTIFICATION DE SUSPENSION.
// Le cabinet a suspendu l'accès de l'entreprise à Vyzor (réversible, données
// conservées). On informe le dirigeant et on l'oriente vers l'app où il
// trouvera un bouton « Demander la réactivation » (le cabinet seul réactive).
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";

type SuspensionEmailTemplateInput = {
  /** Nom de l'entreprise (Company) suspendue. */
  companyName: string;
  /** URL de connexion à l'app (le dirigeant y verra le popup de demande). */
  appUrl: string;
  /** Nom du cabinet émetteur (optionnel, pour personnaliser). */
  firmName?: string;
};

export function buildSuspensionEmailTemplate({
  companyName,
  appUrl,
  firmName,
}: SuspensionEmailTemplateInput): { subject: string; html: string; text: string } {
  const companyPlain = companyName.trim() || "votre entreprise";
  const firmPlain = firmName?.trim() || "Votre cabinet comptable";
  const safeCompany = escapeHtml(companyPlain);
  const safeFirm = escapeHtml(firmPlain);
  const subject = `Votre accès Vyzor a été suspendu — ${companyPlain}`;

  const html = renderEmailLayout({
    title: subject,
    preheader: `${firmPlain} a suspendu votre accès Vyzor. Vos données sont conservées.`,
    headingHtml: `Accès suspendu pour <span style="color:#C5A059;">${safeCompany}</span>`,
    paragraphs: [
      `${safeFirm} a temporairement suspendu votre accès à Vyzor. Vos données sont <strong style="color:#ffffff;">conservées</strong> et seront de nouveau disponibles dès la réactivation.`,
      `Seul votre cabinet peut réactiver votre accès. Connectez-vous pour lui envoyer une demande de réactivation en un clic, ou contactez-le directement.`,
    ],
    cta: { label: "Demander la réactivation", url: appUrl },
    notice: `Vous recevez cet email car ${safeFirm} gère votre dossier sur Vyzor. Pour toute question, rapprochez-vous de votre cabinet.`,
  });

  const text = [
    `Votre accès Vyzor a été suspendu — ${companyPlain}`,
    "",
    `${firmPlain} a temporairement suspendu votre accès à Vyzor.`,
    "Vos données sont conservées et seront de nouveau disponibles après réactivation.",
    "Seul votre cabinet peut réactiver votre accès — connectez-vous pour lui envoyer une demande :",
    appUrl,
  ].join("\n");

  return { subject, html, text };
}
