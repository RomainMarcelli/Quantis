// lib/email/templates/reactivationRequestEmailTemplate.test.ts
// Vérifie le template « demande de réactivation » (entreprise → cabinet) :
// sujet, lien portefeuille, contact demandeur (optionnel) et anti-injection.
import { describe, expect, it } from "vitest";
import { buildReactivationRequestEmailTemplate } from "@/lib/email/templates/reactivationRequestEmailTemplate";

describe("buildReactivationRequestEmailTemplate", () => {
  const base = {
    companyName: "Acme SAS",
    requesterEmail: "dirigeant@acme.fr",
    portfolioUrl: "https://app.vyzor.fr/cabinet/portefeuille",
  };

  it("compose un sujet « Demande de réactivation » avec le nom d'entreprise", () => {
    const { subject } = buildReactivationRequestEmailTemplate(base);
    expect(subject).toContain("Demande de réactivation");
    expect(subject).toContain("Acme SAS");
  });

  it("inclut le CTA vers le portefeuille et l'email du demandeur", () => {
    const { html, text } = buildReactivationRequestEmailTemplate(base);
    expect(html).toContain("https://app.vyzor.fr/cabinet/portefeuille");
    expect(html).toContain("Ouvrir mon portefeuille");
    expect(html).toContain("dirigeant@acme.fr");
    expect(text).toContain("dirigeant@acme.fr");
  });

  it("reste valide sans email de demandeur (champ optionnel)", () => {
    const { html, text } = buildReactivationRequestEmailTemplate({
      companyName: "Acme",
      portfolioUrl: "https://app.vyzor.fr/cabinet/portefeuille",
    });
    expect(html).toContain("https://app.vyzor.fr/cabinet/portefeuille");
    expect(html).not.toContain("mailto:");
    expect(text).not.toContain("Contact du demandeur");
  });

  it("échappe le HTML du nom d'entreprise (anti-injection)", () => {
    const { html } = buildReactivationRequestEmailTemplate({
      ...base,
      companyName: "<b>x</b>",
    });
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;b&gt;");
  });
});
