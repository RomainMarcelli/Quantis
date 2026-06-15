// lib/email/templates/firmAccountDeletedEmailTemplate.test.ts
// Vérifie le template « confirmation au cabinet » (suppression de son compte) :
// sujet, récap des accès fermés en liste, repli sans nom de cabinet,
// anti-injection.
import { describe, expect, it } from "vitest";
import { buildFirmAccountDeletedEmailTemplate } from "@/lib/email/templates/firmAccountDeletedEmailTemplate";

describe("buildFirmAccountDeletedEmailTemplate", () => {
  const base = {
    firmName: "Cabinet Test",
    companyNames: ["Acme SAS", "Beta SARL"],
    appUrl: "https://app.vyzor.fr/login",
  };

  it("compose un sujet de confirmation de suppression", () => {
    const { subject } = buildFirmAccountDeletedEmailTemplate(base);
    expect(subject.toLowerCase()).toContain("suppression");
    expect(subject).toContain("cabinet");
  });

  it("récapitule tous les accès fermés dans le corps + le nom du cabinet", () => {
    const { html, text } = buildFirmAccountDeletedEmailTemplate(base);
    expect(html).toContain("Cabinet Test");
    expect(html).toContain("Acme SAS");
    expect(html).toContain("Beta SARL");
    // Liste HTML <li> pour chaque accès
    expect(html).toContain("<li");
    expect(text).toContain("Acme SAS");
    expect(text).toContain("Beta SARL");
    expect(text.toLowerCase()).toContain("irréversible");
  });

  it("n'affiche pas de liste quand aucun accès n'est fermé", () => {
    const { html } = buildFirmAccountDeletedEmailTemplate({
      firmName: "Cabinet Test",
      companyNames: [],
      appUrl: "https://app.vyzor.fr/login",
    });
    expect(html).not.toContain("<li");
    expect(html).not.toContain("accès suivants ont été fermés");
  });

  it("retombe sur un libellé générique sans nom de cabinet", () => {
    const { html } = buildFirmAccountDeletedEmailTemplate({
      companyNames: ["Acme"],
      appUrl: "https://app.vyzor.fr/login",
    });
    expect(html).toContain("votre cabinet");
  });

  it("échappe le HTML des noms (anti-injection)", () => {
    const { html } = buildFirmAccountDeletedEmailTemplate({
      ...base,
      companyNames: ["<img src=x>"],
    });
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;img");
  });
});
