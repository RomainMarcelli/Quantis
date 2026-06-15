// lib/server/companyAccessEmailService.ts
// Envois transactionnels liés au CYCLE DE VIE D'ACCÈS d'une entreprise (Lot 1b
// de la feature suspension) :
//   - sendSuspensionEmail        : cabinet → entreprise, « accès suspendu ».
//   - sendReactivationRequestEmail : entreprise → cabinet, « demande de réactivation ».
// Tous deux best-effort via Resend : si RESEND_API_KEY est absent (dev) ou si
// l'envoi échoue, on NE casse PAS l'action métier (suspension / demande) — on
// log et on retourne `{ sent: false }`. Même pattern que invitationEmailService.
import { buildSuspensionEmailTemplate } from "@/lib/email/templates/suspensionEmailTemplate";
import { buildReactivationRequestEmailTemplate } from "@/lib/email/templates/reactivationRequestEmailTemplate";
import { buildFirmDeletedEmailTemplate } from "@/lib/email/templates/firmDeletedEmailTemplate";
import { buildFirmAccountDeletedEmailTemplate } from "@/lib/email/templates/firmAccountDeletedEmailTemplate";
import { getResendClient, getResendFromEmail } from "@/lib/server/resendClient";
import { getEmailLogoAttachment } from "@/lib/server/emailLogoAttachment";

export type AccessEmailResult = { sent: true } | { sent: false; reason: string };

async function sendBestEffort(
  to: string,
  template: { subject: string; html: string; text: string },
  context: string
): Promise<AccessEmailResult> {
  const recipient = to.trim().toLowerCase();
  if (!recipient) {
    return { sent: false, reason: "Email destinataire manquant." };
  }
  try {
    const logo = getEmailLogoAttachment();
    await getResendClient().emails.send({
      from: getResendFromEmail(),
      to: recipient,
      subject: template.subject,
      html: template.html,
      text: template.text,
      ...(logo ? { attachments: [logo] } : {}),
    });
    return { sent: true };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Échec d'envoi inconnu.";
    console.warn(`[companyAccessEmailService] ${context} échoué (best-effort):`, reason);
    return { sent: false, reason };
  }
}

type SendSuspensionEmailInput = {
  to: string;
  companyName: string;
  appUrl: string;
  firmName?: string;
};

export async function sendSuspensionEmail(
  input: SendSuspensionEmailInput
): Promise<AccessEmailResult> {
  const template = buildSuspensionEmailTemplate({
    companyName: input.companyName,
    appUrl: input.appUrl,
    firmName: input.firmName,
  });
  return sendBestEffort(input.to, template, "envoi email suspension");
}

type SendReactivationRequestEmailInput = {
  to: string;
  companyName: string;
  requesterEmail?: string;
  portfolioUrl: string;
};

export async function sendReactivationRequestEmail(
  input: SendReactivationRequestEmailInput
): Promise<AccessEmailResult> {
  const template = buildReactivationRequestEmailTemplate({
    companyName: input.companyName,
    requesterEmail: input.requesterEmail,
    portfolioUrl: input.portfolioUrl,
  });
  return sendBestEffort(input.to, template, "envoi email demande de réactivation");
}

type SendFirmDeletedEmailInput = {
  to: string;
  companyName: string;
  appUrl: string;
  firmName?: string;
};

export async function sendFirmDeletedEmail(
  input: SendFirmDeletedEmailInput
): Promise<AccessEmailResult> {
  const template = buildFirmDeletedEmailTemplate({
    companyName: input.companyName,
    appUrl: input.appUrl,
    firmName: input.firmName,
  });
  return sendBestEffort(input.to, template, "envoi email fermeture (cabinet supprimé)");
}

type SendFirmAccountDeletedEmailInput = {
  /** Email du PROPRIÉTAIRE du cabinet (destinataire unique). */
  to: string;
  /** Nom du cabinet supprimé (optionnel). */
  firmName?: string;
  /** Noms des espaces/entreprises dont l'accès a été fermé. */
  companyNames: string[];
  /** URL Vyzor (page d'accueil / connexion). */
  appUrl: string;
};

/**
 * Confirmation UNIQUE au cabinet que son compte (et tous les accès liés) ont été
 * supprimés. Remplace l'envoi d'un mail par espace : 1 seul mail récapitulatif.
 */
export async function sendFirmAccountDeletedEmail(
  input: SendFirmAccountDeletedEmailInput
): Promise<AccessEmailResult> {
  const template = buildFirmAccountDeletedEmailTemplate({
    firmName: input.firmName,
    companyNames: input.companyNames,
    appUrl: input.appUrl,
  });
  return sendBestEffort(input.to, template, "envoi email confirmation suppression cabinet");
}
