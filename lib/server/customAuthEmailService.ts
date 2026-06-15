// lib/server/customAuthEmailService.ts
// Envoi des emails d'auth MAISON (niveau 2) via Resend, depuis admin@vyzor.fr.
// Réutilise les templates HTML existants (DA Vyzor) en leur passant nos URLs
// tokenisées /verify-email?token= et /reset-password?token= (au lieu des liens
// d'action Firebase). Même mécanique que invitationEmailService.
import { buildVerificationEmailTemplate } from "@/lib/email/templates/verificationEmailTemplate";
import { buildPasswordResetEmailTemplate } from "@/lib/email/templates/passwordResetEmailTemplate";
import { getResendClient, getResendFromEmail } from "@/lib/server/resendClient";
import { getEmailLogoAttachment } from "@/lib/server/emailLogoAttachment";

/** Envoie l'email de vérification d'email pointant vers /verify-email?token=. */
export async function sendVerifyEmail(input: {
  to: string;
  verifyUrl: string;
  firstName?: string;
}): Promise<void> {
  const template = buildVerificationEmailTemplate({
    firstName: input.firstName,
    verificationUrl: input.verifyUrl,
  });
  const logo = getEmailLogoAttachment();
  await getResendClient().emails.send({
    from: getResendFromEmail(),
    to: input.to.trim().toLowerCase(),
    subject: template.subject,
    html: template.html,
    text: template.text,
    ...(logo ? { attachments: [logo] } : {}),
  });
}

/** Envoie l'email de réinitialisation pointant vers /reset-password?token=. */
export async function sendResetEmail(input: {
  to: string;
  resetUrl: string;
  firstName?: string;
}): Promise<void> {
  const template = buildPasswordResetEmailTemplate({
    firstName: input.firstName,
    resetUrl: input.resetUrl,
  });
  const logo = getEmailLogoAttachment();
  await getResendClient().emails.send({
    from: getResendFromEmail(),
    to: input.to.trim().toLowerCase(),
    subject: template.subject,
    html: template.html,
    text: template.text,
    ...(logo ? { attachments: [logo] } : {}),
  });
}
