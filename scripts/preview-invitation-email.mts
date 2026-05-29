// scripts/preview-invitation-email.mts
// Génère un rendu HTML statique de l'email d'invitation (depuis le VRAI template)
// pour valider le visuel avant tout envoi réel.
//   npx tsx scripts/preview-invitation-email.mts
// → écrit preview/invitation-email.html (ouvrir dans un navigateur).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildInvitationEmailTemplate } from "../lib/email/templates/invitationEmailTemplate.ts";

const template = buildInvitationEmailTemplate({
  companyName: "Boulangerie Martin",
  firmName: "Cabinet Durand & Associés",
  activationUrl: "https://app.vyzor.fr/activate?token=demo-1a2b3c4d-5e6f-7890-abcd-ef0123456789",
  expiresInDays: 7,
});

const outDir = join(process.cwd(), "preview");
mkdirSync(outDir, { recursive: true });

const htmlPath = join(outDir, "invitation-email.html");
writeFileSync(htmlPath, template.html, "utf8");

const txtPath = join(outDir, "invitation-email.txt");
writeFileSync(txtPath, `Subject: ${template.subject}\n\n${template.text}\n`, "utf8");

console.log("Rendu généré :");
console.log("  HTML :", htmlPath);
console.log("  Texte:", txtPath);
console.log("  Sujet:", template.subject);
