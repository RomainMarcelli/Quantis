// lib/email/templates/invitationEmailTemplate.ts
// Template transactionnel d'invitation cabinet → dirigeant (DA Vyzor).
// Le cabinet a créé le dossier de l'entreprise et invite le dirigeant à activer
// son accès au cockpit via un lien tokenisé (/activate?token=).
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
  const safeCompany = companyName.trim() || "votre entreprise";
  const inviter = firmName?.trim() || "Votre cabinet comptable";
  const subject = `Activez votre accès Vyzor — ${safeCompany}`;

  const html = `
  <!doctype html>
  <html lang="fr">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>${subject}</title>
    </head>
    <body style="margin:0;padding:0;background:#09090b;color:#e4e4e7;font-family:Inter,Segoe UI,Arial,sans-serif;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;background:#09090b;">
        <tr>
          <td align="center">
            <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;background:#111218;border:1px solid #27272a;border-radius:16px;overflow:hidden;">
              <tr>
                <td style="padding:26px 32px 10px 32px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#a1a1aa;">Vyzor</td>
              </tr>
              <tr>
                <td style="padding:0 32px 0 32px;font-size:30px;line-height:1.2;font-weight:700;color:#ffffff;">
                  Accédez au cockpit de <span style="color:#C5A059;">${safeCompany}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:14px 32px 0 32px;font-size:15px;line-height:1.65;color:#d4d4d8;">
                  ${inviter} vous invite à activer votre espace Vyzor pour suivre la santé financière de ${safeCompany} : trésorerie, KPIs, simulateur et rapports.
                </td>
              </tr>
              <tr>
                <td style="padding:24px 32px 0 32px;">
                  <a href="${activationUrl}" style="display:inline-block;background:#C5A059;color:#09090b;text-decoration:none;border-radius:12px;padding:13px 20px;font-weight:700;font-size:14px;">
                    Activer mon accès
                  </a>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 32px 0 32px;font-size:13px;line-height:1.6;color:#a1a1aa;">
                  Vous définirez votre mot de passe à l'étape suivante. Ce lien est valable ${expiresInDays} jours et à usage unique.
                </td>
              </tr>
              <tr>
                <td style="padding:16px 32px 26px 32px;font-size:12px;line-height:1.6;color:#71717a;word-break:break-all;">
                  Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br />
                  <a href="${activationUrl}" style="color:#C5A059;">${activationUrl}</a>
                </td>
              </tr>
            </table>
            <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;">
              <tr>
                <td style="padding:16px 32px;font-size:11px;color:#52525b;">
                  Vous recevez cet email car ${inviter} a créé un dossier à votre nom sur Vyzor. Si vous n'êtes pas concerné·e, ignorez ce message.
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>`;

  const text = [
    `Activez votre accès Vyzor — ${safeCompany}`,
    "",
    `${inviter} vous invite à activer votre espace Vyzor pour ${safeCompany}.`,
    "Définissez votre mot de passe et accédez à votre cockpit :",
    activationUrl,
    "",
    `Lien valable ${expiresInDays} jours, à usage unique.`,
  ].join("\n");

  return { subject, html, text };
}
