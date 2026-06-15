// lib/email/templates/baseEmailLayout.ts
// Shell HTML PARTAGÉ des emails transactionnels Vyzor (vérification, reset,
// invitation). Source unique de la DA email → cohérence et « même soin ».
//
// Compatibilité clients mail (Gmail, Outlook, Apple Mail) :
//   - mise en page en <table> (flex/grid non fiables en email) ;
//   - styles INLINE (pas de classes externes), sauf une petite <style> pour le
//     responsive et la substitution de police Outlook ;
//   - largeur 600px centrée, padding généreux, interligne confortable ;
//   - bouton « bulletproof » (VML conditionnel pour Outlook) ;
//   - texte de pré-en-tête (preheader) masqué pour l'aperçu boîte de réception.
//
// NB : les couleurs sont en HEX en dur — VOLONTAIRE pour l'email (les clients
// mail n'ont pas accès à nos tokens CSS --app-*). La règle « tokens only » du
// SKILL frontend concerne l'UI de l'app, pas les emails.

const GOLD = "#C5A059";
const BG = "#09090b";
const CARD = "#111218";
const BORDER = "#27272a";

export type EmailCta = { label: string; url: string };

export type EmailLayoutInput = {
  /** Titre <title> + accessibilité. */
  title: string;
  /** Texte d'aperçu (masqué) affiché par la boîte de réception. */
  preheader: string;
  /** Titre principal (HTML autorisé pour l'accent or via <span>). */
  headingHtml: string;
  /** Paragraphes de corps (texte déjà échappé si dynamique). */
  paragraphs: string[];
  /** Bouton d'action principal. */
  cta: EmailCta;
  /** Encadré secondaire (note spam / ignorer…). Optionnel. */
  notice?: string;
  /** Si fourni, affiche le bloc « copiez ce lien » de secours. */
  fallbackUrl?: string;
  /** Pied de page (défaut : signature Vyzor). */
  footer?: string;
  /**
   * URL ABSOLUE du logo (PNG — le SVG est bloqué par la plupart des clients
   * mail). Par défaut, dérivée de l'origine de `cta.url`. Le nom « Vyzor » est
   * toujours affiché à côté (et sert de repli si l'image est bloquée).
   */
  logoUrl?: string;
};

/**
 * Le logo voyage en PIÈCE JOINTE INLINE (CID), référencé ici par
 * `cid:vyzor-logo`. C'est la SEULE méthode fiable dans TOUS les clients mail
 * (Gmail inclus) SANS hébergement public : l'image est embarquée dans l'email
 * envoyé. L'attachement est ajouté côté envoi (lib/server/emailLogoAttachment).
 * `logoUrl` permet de forcer une URL absolue à la place (ex. preview HTML pur).
 */
export const EMAIL_LOGO_CID = "vyzor-logo";

/** Échappe le HTML pour interpoler en toute sécurité un nom/valeur dynamique. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(url: string): string {
  return url.replace(/"/g, "&quot;");
}

export function renderEmailLayout({
  title,
  preheader,
  headingHtml,
  paragraphs,
  cta,
  notice,
  fallbackUrl,
  footer = "Vyzor — Cockpit financier pour PME",
  logoUrl,
}: EmailLayoutInput): string {
  const ctaUrl = escapeAttr(cta.url);
  // Logo via pièce jointe inline (cid:) par défaut ; `logoUrl` force une URL.
  const logoSrc = logoUrl ?? `cid:${EMAIL_LOGO_CID}`;

  // En-tête de marque : logo + nom « Vyzor » (doré) côte à côte. Table pour
  // l'alignement vertical fiable en email. Le nom reste visible même si l'image
  // est bloquée par le client (alt + texte doré).
  const brandHeader = `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                  <td style="vertical-align:middle;padding-right:12px;">
                    <img src="${escapeAttr(logoSrc)}" width="40" height="40" alt="Vyzor" style="display:block;border:0;outline:none;text-decoration:none;width:40px;height:40px;max-width:40px;max-height:40px;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <span style="font-size:21px;font-weight:700;letter-spacing:0.4px;color:#D4AF6A;">Vyzor</span>
                  </td>
                </tr></table>`;
  // title / preheader / label CTA sont du TEXTE → échappés avant injection HTML
  // (le nom d'entreprise du sujet d'invitation s'y retrouve). headingHtml,
  // paragraphs et notice sont du HTML par contrat (l'appelant échappe ses
  // valeurs dynamiques).
  const safeTitle = escapeHtml(title);
  const safePreheader = escapeHtml(preheader);
  const safeCtaLabel = escapeHtml(cta.label);

  const paragraphsHtml = paragraphs
    .map(
      (p, i) =>
        `<tr><td class="vy-card-pad" style="padding:${i === 0 ? 18 : 12}px 36px 0 36px;font-size:15px;line-height:1.7;color:#d4d4d8;">${p}</td></tr>`
    )
    .join("");

  const noticeHtml = notice
    ? `<tr><td class="vy-card-pad" style="padding:20px 36px 0 36px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid ${BORDER};border-radius:12px;background:#0b0c10;">
                  <tr><td style="padding:13px 16px;font-size:13px;line-height:1.65;color:#a1a1aa;">${notice}</td></tr>
                </table>
              </td></tr>`
    : "";

  const fallbackHtml = fallbackUrl
    ? `<tr><td class="vy-card-pad" style="padding:20px 36px 0 36px;font-size:13px;line-height:1.65;color:#a1a1aa;">
                Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br />
                <a href="${escapeAttr(fallbackUrl)}" style="color:#f4f4f5;word-break:break-all;">${fallbackUrl}</a>
              </td></tr>`
    : "";

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="x-apple-disable-message-reformatting" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <title>${safeTitle}</title>
    <!--[if mso]><style>* { font-family: Arial, sans-serif !important; }</style><![endif]-->
    <style>
      @media only screen and (max-width: 620px) {
        .vy-card-pad { padding-left: 22px !important; padding-right: 22px !important; }
        .vy-h1 { font-size: 26px !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background:${BG};color:#e4e4e7;font-family:Inter,'Segoe UI',Arial,sans-serif;-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${safePreheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${BG};">
      <tr>
        <td align="center" style="padding:32px 14px;">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px;background:${CARD};border:1px solid ${BORDER};border-radius:18px;overflow:hidden;">
            <tr>
              <td class="vy-card-pad" style="padding:30px 36px 0 36px;">
                ${brandHeader}
              </td>
            </tr>
            <tr>
              <td class="vy-card-pad vy-h1" style="padding:18px 36px 0 36px;font-size:30px;line-height:1.25;font-weight:700;color:#ffffff;">
                ${headingHtml}
              </td>
            </tr>
            ${paragraphsHtml}
            <tr>
              <td class="vy-card-pad" style="padding:28px 36px 4px 36px;">
                <!--[if mso]>
                <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${ctaUrl}" style="height:50px;v-text-anchor:middle;width:300px;" arcsize="24%" strokecolor="${GOLD}" fillcolor="${GOLD}">
                <w:anchorlock/>
                <center style="color:#09090b;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${safeCtaLabel}</center>
                </v:roundrect>
                <![endif]-->
                <!--[if !mso]><!-->
                <a href="${ctaUrl}" style="display:inline-block;background:${GOLD};color:#09090b;text-decoration:none;border-radius:12px;padding:15px 30px;font-weight:700;font-size:15px;line-height:1;">${safeCtaLabel}</a>
                <!--<![endif]-->
              </td>
            </tr>
            ${noticeHtml}
            ${fallbackHtml}
            <tr>
              <td class="vy-card-pad" style="padding:26px 36px 28px 36px;">
                <div style="border-top:1px solid ${BORDER};padding-top:16px;font-size:12px;line-height:1.6;color:#71717a;">${footer}</div>
              </td>
            </tr>
          </table>
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px;">
            <tr><td style="padding:16px 36px;font-size:11px;line-height:1.6;color:#52525b;text-align:center;">© Vyzor — Cet email fait suite à une action sur votre compte.</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
