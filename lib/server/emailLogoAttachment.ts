// lib/server/emailLogoAttachment.ts
// Fournit le logo Vyzor en PIÈCE JOINTE INLINE (CID) pour les emails Resend.
// Référencé dans le HTML par `cid:vyzor-logo` (cf. EMAIL_LOGO_CID). L'image
// voyage DANS l'email → s'affiche dans tous les clients (Gmail inclus) sans
// dépendre d'un hébergement public. Lu une seule fois (mémoïsé).
import { readFileSync } from "node:fs";
import path from "node:path";
import { EMAIL_LOGO_CID } from "@/lib/email/templates/baseEmailLayout";

export type EmailLogoAttachment = {
  filename: string;
  /** Contenu base64 du PNG. */
  content: string;
  contentType: string;
  /** Référence CID utilisée par `cid:` dans le HTML. */
  contentId: string;
};

// `undefined` = pas encore tenté ; `null` = lecture échouée (on ne réessaie pas).
let cached: EmailLogoAttachment | null | undefined;

export function getEmailLogoAttachment(): EmailLogoAttachment | null {
  if (cached !== undefined) {
    return cached;
  }
  try {
    // Logo réduit (80×80) DÉDIÉ aux emails — affiché à 40px (retina @2x).
    // Le PNG de l'app (vyzor_ribbon_transparent.png) fait 512×512 : au transfert
    // d'un email, certains clients perdent les attributs width/height et
    // affichent l'image à sa taille NATIVE → logo énorme. Un fichier source
    // déjà petit garantit un rendu raisonnable même dans ce cas.
    const file = path.join(
      process.cwd(),
      "public",
      "images",
      "Logo",
      "vyzor_logo_email.png"
    );
    const content = readFileSync(file).toString("base64");
    cached = {
      filename: "vyzor-logo.png",
      content,
      contentType: "image/png",
      contentId: EMAIL_LOGO_CID,
    };
  } catch {
    // Sans le fichier, on n'attache rien : le nom « Vyzor » doré reste visible.
    cached = null;
  }
  return cached;
}
