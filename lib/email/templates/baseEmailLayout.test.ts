// lib/email/templates/baseEmailLayout.test.ts
// Vérifie le shell email partagé : structure compatible clients mail, bouton
// bulletproof (Outlook), preheader, et l'échappement HTML des valeurs dynamiques.
import { describe, expect, it } from "vitest";
import { escapeHtml, renderEmailLayout } from "@/lib/email/templates/baseEmailLayout";
import { buildInvitationEmailTemplate } from "@/lib/email/templates/invitationEmailTemplate";

describe("renderEmailLayout", () => {
  const html = renderEmailLayout({
    title: "Titre",
    preheader: "Aperçu boîte de réception",
    headingHtml: `Bonjour <span style="color:#C5A059;">le monde</span>`,
    paragraphs: ["Premier paragraphe.", "Second paragraphe."],
    cta: { label: "Cliquer ici", url: "https://vyzor.app/go?token=xyz" },
    notice: "Note de sécurité.",
    fallbackUrl: "https://vyzor.app/go?token=xyz",
  });

  it("produit un HTML email compatible (doctype + tables + 600px)", () => {
    expect(html).toContain("<!doctype html>");
    expect(html.toLowerCase()).toContain("<table");
    expect(html).toContain("max-width:600px");
  });

  it("inclut le preheader, le CTA (label + url) et le lien de secours", () => {
    expect(html).toContain("Aperçu boîte de réception");
    expect(html).toContain("Cliquer ici");
    expect(html).toContain("https://vyzor.app/go?token=xyz");
  });

  it("fournit un bouton bulletproof Outlook (VML conditionnel)", () => {
    expect(html).toContain("v:roundrect");
    expect(html).toContain("<!--[if mso]>");
  });

  it("affiche le logo inline (cid:) + le nom « Vyzor » doré dans l'en-tête", () => {
    expect(html).toContain('src="cid:vyzor-logo"'); // pièce jointe inline
    expect(html).toContain('alt="Vyzor"');
    expect(html).toContain("#D4AF6A"); // nom Vyzor en doré
    expect(html).toContain(">Vyzor<");
  });

  it("permet de forcer une URL de logo explicite (preview HTML)", () => {
    const withUrl = renderEmailLayout({
      title: "T",
      preheader: "P",
      headingHtml: "H",
      paragraphs: ["x"],
      cta: { label: "L", url: "https://vyzor.app/go?token=1" },
      logoUrl: "https://cdn.example.com/logo.png",
    });
    expect(withUrl).toContain('src="https://cdn.example.com/logo.png"');
    expect(withUrl).not.toContain("cid:vyzor-logo");
  });

  it("rend les paragraphes et l'encadré de note", () => {
    expect(html).toContain("Premier paragraphe.");
    expect(html).toContain("Second paragraphe.");
    expect(html).toContain("Note de sécurité.");
  });
});

describe("escapeHtml", () => {
  it("échappe les caractères dangereux", () => {
    expect(escapeHtml(`<b>"a"&'b'</b>`)).toBe("&lt;b&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/b&gt;");
  });
});

describe("buildInvitationEmailTemplate (via shell partagé)", () => {
  it("échappe le nom d'entreprise dans le HTML (anti-injection)", () => {
    const result = buildInvitationEmailTemplate({
      companyName: `<script>x</script>`,
      activationUrl: "https://vyzor.app/activate?token=abc",
      firmName: "Cabinet Test",
    });
    expect(result.html).not.toContain("<script>x</script>");
    expect(result.html).toContain("&lt;script&gt;");
    // Le lien d'activation et le CTA restent présents.
    expect(result.html).toContain("https://vyzor.app/activate?token=abc");
    expect(result.html).toContain("Activer mon accès");
    expect(result.subject).toContain("Activez votre accès Vyzor");
  });
});
