// lib/email/templates/firmDeletedEmailTemplate.test.ts
// Vérifie le template « fermeture d'accès » (cabinet supprimé → entreprise) :
// sujet, mention « définitivement fermé », CTA et anti-injection.
import { describe, expect, it } from "vitest";
import { buildFirmDeletedEmailTemplate } from "@/lib/email/templates/firmDeletedEmailTemplate";

describe("buildFirmDeletedEmailTemplate", () => {
  const base = {
    companyName: "Acme SAS",
    appUrl: "https://app.vyzor.fr/login",
    firmName: "Cabinet Test",
  };

  it("compose un sujet de fermeture avec le nom de l'entreprise", () => {
    const { subject } = buildFirmDeletedEmailTemplate(base);
    expect(subject).toContain("Acme SAS");
    expect(subject.toLowerCase()).toContain("fermeture");
  });

  it("annonce une fermeture définitive et inclut le nom du cabinet + CTA", () => {
    const { html, text } = buildFirmDeletedEmailTemplate(base);
    expect(html).toContain("Acme SAS");
    expect(html).toContain("Cabinet Test");
    expect(html).toContain("définitivement fermé");
    expect(html).toContain("https://app.vyzor.fr/login");
    expect(text.toLowerCase()).toContain("irréversible");
  });

  it("retombe sur un libellé générique sans nom de cabinet", () => {
    const { html } = buildFirmDeletedEmailTemplate({
      companyName: "Acme",
      appUrl: "https://app.vyzor.fr/login",
    });
    expect(html).toContain("Votre cabinet comptable");
  });

  it("échappe le HTML du nom d'entreprise (anti-injection)", () => {
    const { html } = buildFirmDeletedEmailTemplate({
      ...base,
      companyName: "<img src=x>",
    });
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;img");
  });
});
