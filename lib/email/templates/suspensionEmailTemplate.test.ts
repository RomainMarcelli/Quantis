// lib/email/templates/suspensionEmailTemplate.test.ts
// Vérifie le template « accès suspendu » (cabinet → entreprise) : sujet, valeurs
// dynamiques, CTA, défauts et anti-injection HTML.
import { describe, expect, it } from "vitest";
import { buildSuspensionEmailTemplate } from "@/lib/email/templates/suspensionEmailTemplate";

describe("buildSuspensionEmailTemplate", () => {
  const base = {
    companyName: "Acme SAS",
    appUrl: "https://app.vyzor.fr/login",
    firmName: "Cabinet Test",
  };

  it("compose un sujet contenant le nom de l'entreprise", () => {
    const { subject } = buildSuspensionEmailTemplate(base);
    expect(subject).toContain("Acme SAS");
    expect(subject.toLowerCase()).toContain("suspendu");
  });

  it("inclut le nom de l'entreprise, du cabinet et le CTA vers l'app", () => {
    const { html, text } = buildSuspensionEmailTemplate(base);
    expect(html).toContain("Acme SAS");
    expect(html).toContain("Cabinet Test");
    expect(html).toContain("https://app.vyzor.fr/login");
    expect(html).toContain("Demander la réactivation"); // label CTA
    expect(text).toContain("https://app.vyzor.fr/login");
  });

  it("retombe sur des libellés génériques sans nom de cabinet", () => {
    const { html } = buildSuspensionEmailTemplate({
      companyName: "Acme",
      appUrl: "https://app.vyzor.fr/login",
    });
    expect(html).toContain("Votre cabinet comptable");
  });

  it("échappe le HTML du nom d'entreprise (anti-injection)", () => {
    const { html } = buildSuspensionEmailTemplate({
      ...base,
      companyName: "<script>x</script>",
    });
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("produit un HTML email valide (doctype + 600px)", () => {
    const { html } = buildSuspensionEmailTemplate(base);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("max-width:600px");
  });
});
