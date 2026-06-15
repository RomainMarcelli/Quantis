// lib/server/invitationEmailService.ts
// Envoi de l'email d'invitation cabinet → dirigeant (lien d'activation tokenisé)
// via Resend. Best-effort : si RESEND_API_KEY n'est pas configuré ou si l'envoi
// échoue, on NE casse PAS la création de l'invitation (l'appelant retourne
// l'URL pour un partage manuel de secours). Le résultat indique si l'email est
// bien parti.
import { buildInvitationEmailTemplate } from "@/lib/email/templates/invitationEmailTemplate";
import { getResendClient, getResendFromEmail } from "@/lib/server/resendClient";
import { getEmailLogoAttachment } from "@/lib/server/emailLogoAttachment";

type SendInvitationEmailInput = {
  to: string;
  companyName: string;
  activationUrl: string;
  firmName?: string;
  expiresInDays?: number;
};

export type SendInvitationEmailResult =
  | { sent: true }
  | { sent: false; reason: string };

export async function sendInvitationEmail(
  input: SendInvitationEmailInput
): Promise<SendInvitationEmailResult> {
  const to = input.to.trim().toLowerCase();
  if (!to) {
    return { sent: false, reason: "Email destinataire manquant." };
  }

  const template = buildInvitationEmailTemplate({
    companyName: input.companyName,
    activationUrl: input.activationUrl,
    firmName: input.firmName,
    expiresInDays: input.expiresInDays,
  });

  try {
    const logo = getEmailLogoAttachment();
    await getResendClient().emails.send({
      from: getResendFromEmail(),
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
      ...(logo ? { attachments: [logo] } : {}),
    });
    return { sent: true };
  } catch (error) {
    // RESEND_API_KEY absent (dev) ou erreur d'envoi : best-effort, on log et on
    // laisse l'appelant retomber sur le partage manuel du lien.
    const reason = error instanceof Error ? error.message : "Échec d'envoi inconnu.";
    console.warn("[invitationEmailService] envoi email invitation échoué (best-effort):", reason);
    return { sent: false, reason };
  }
}
