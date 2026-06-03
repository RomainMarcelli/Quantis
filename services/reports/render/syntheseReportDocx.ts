// File: services/reports/render/syntheseReportDocx.ts
// Role: rendu Word du rapport "synthèse" via la lib `docx`. Délègue les
// briques communes (palette, cover, toc, financialTable, constatParagraph,
// heading/sectionCaps/body/muted/cell) au module `_shared.docx`.

import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, AlignmentType,
} from "docx";
import {
  GOLD, INK, MUTED, GREEN, signalColor,
  heading, sectionCaps, body, muted, pageBreak, constatParagraph, cell,
  financialTable, coverChildren, tocChildren,
} from "@/services/reports/render/_shared.docx";
import type {
  SyntheseReportPayload, BilanRow, CdrRow,
} from "@/services/reports/buildSyntheseReportPayload";

function kpiTilesParagraphs(items: SyntheseReportPayload["valueCreationItems"]): Paragraph[] {
  const out: Paragraph[] = [];
  for (const it of items) {
    out.push(new Paragraph({
      spacing: { before: 60 },
      children: [new TextRun({ text: (it.label || "").toUpperCase(), bold: true, size: 16, color: MUTED })],
    }));
    out.push(new Paragraph({
      children: [new TextRun({ text: it.valueLabel ?? "", bold: true, size: 26, color: signalColor(it.signal) })],
    }));
    if (it.description) {
      out.push(new Paragraph({ children: [new TextRun({ text: it.description, size: 17, color: MUTED })] }));
    }
  }
  return out;
}

function bilanActifRows(rows: BilanRow[]) {
  return rows.map((r) => ({ label: r.label, kind: r.kind, indent: r.indent, values: [r.brut ?? "", r.amort ?? "", r.net ?? "", r.netN1 ?? ""] }));
}
function bilanPassifRows(rows: BilanRow[]) {
  return rows.map((r) => ({ label: r.label, kind: r.kind, indent: r.indent, values: [r.net ?? "", r.netN1 ?? ""] }));
}
function cdrRowsM(rows: CdrRow[]) {
  return rows.map((r) => ({ label: r.label, kind: r.kind, indent: r.indent, values: [r.montant ?? "", r.pctCa ?? ""] }));
}

export async function renderSyntheseDocx(p: SyntheseReportPayload): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];
  const ci = p.companyInfo ?? {};

  // Cover + Sommaire (factorisés).
  children.push(...coverChildren(p));
  children.push(...tocChildren(p.toc ?? []));

  // ── Synthèse Vyzor ──
  children.push(heading("Synthèse Vyzor", 1));
  const bandParts: string[] = [];
  if (ci.nafCode) bandParts.push(ci.nafLabel ? `NAF : ${ci.nafCode} — ${ci.nafLabel}` : `NAF : ${ci.nafCode}`);
  if (ci.effectif !== undefined && ci.effectif !== null) bandParts.push(ci.effectifBracket ? `Effectif : ${ci.effectif} (${ci.effectifBracket})` : `Effectif : ${ci.effectif}`);
  if (p.periodLabel) bandParts.push(`Exercice : ${p.periodLabel}`);
  if (bandParts.length) children.push(muted(bandParts.join("  ·  ")));
  children.push(new Paragraph({ children: [] }));

  if (p.score?.verdict) children.push(body(p.score.verdict, 22));
  if (p.score?.variation?.text) children.push(muted(p.score.variation.text));
  children.push(new Paragraph({ children: [] }));

  const score = p.score?.value ?? null;
  if (score !== null) {
    children.push(new Paragraph({
      children: [
        new TextRun({ text: `Score Vyzor : ${Math.round(score)}/100`, bold: true, size: 36, color: INK }),
        ...(p.score?.label ? [new TextRun({ text: `  ·  ${p.score.label}`, size: 22, color: GOLD })] : []),
      ],
    }));
  }
  const piliers = p.score?.piliers ?? [];
  if (piliers.length) {
    children.push(new Table({
      width: { size: 60, type: WidthType.PERCENTAGE },
      rows: piliers.map((pil) => new TableRow({
        children: [cell(pil.label, { align: AlignmentType.LEFT }), cell(pil.valueLabel ?? "", { align: AlignmentType.RIGHT })],
      })),
    }));
  }

  const be = p.breakeven ?? {};
  if (be.ratio !== null && be.ratio !== undefined) {
    children.push(sectionCaps("Seuil de rentabilité"));
    const ratioPct = Math.round(be.ratio * 100);
    children.push(body(`CA : ${be.caLabel ?? ""}  ·  Point mort : ${be.pointMortLabel ?? ""}`));
    children.push(be.ratio < 1
      ? body(`${ratioPct} % du point mort atteint — écart de ${be.ecartLabel ?? ""} à combler.`)
      : body(`${ratioPct} % du point mort — point mort dépassé de ${be.ecartLabel ?? ""}.`, 20, GREEN));
  }

  if (p.executiveSummary) {
    children.push(sectionCaps("Résumé exécutif"));
    children.push(body(p.executiveSummary));
  }

  const keyKpis = (p.keyKpis ?? []).filter((k) => k.valueLabel);
  if (keyKpis.length) {
    children.push(sectionCaps("Indicateurs clés"));
    const cols = 3;
    const rows: TableRow[] = [];
    for (let i = 0; i < keyKpis.length; i += cols) {
      const slice = keyKpis.slice(i, i + cols);
      rows.push(new TableRow({
        children: Array.from({ length: cols }, (_, j) => {
          const k = slice[j];
          if (!k) return cell("");
          return new TableCell({
            children: [
              new Paragraph({ children: [new TextRun({ text: (k.label || "").toUpperCase(), bold: true, size: 16, color: MUTED })] }),
              new Paragraph({ children: [new TextRun({ text: k.valueLabel ?? "", bold: true, size: 26, color: signalColor(k.signal) })] }),
            ],
          });
        }),
      }));
    }
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
  }

  if ((p.constats ?? []).length) {
    children.push(sectionCaps("Constats"));
    for (const c of p.constats) children.push(constatParagraph(c.message, c.severity));
  }
  children.push(pageBreak());

  // ── Bilan Actif ──
  children.push(heading("Bilan — Actif", 1));
  children.push(muted(`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`));
  children.push(new Paragraph({ children: [] }));
  if ((p.bilanActif ?? []).length) {
    children.push(financialTable(["ACTIF", "Brut", "Amort. & Dép.", "Net", "Net N-1"], bilanActifRows(p.bilanActif)));
  }
  children.push(pageBreak());

  // ── Bilan Passif ──
  children.push(heading("Bilan — Passif", 1));
  children.push(muted(`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`));
  children.push(new Paragraph({ children: [] }));
  if ((p.bilanPassif ?? []).length) {
    children.push(financialTable(["PASSIF", "Net", "Net N-1"], bilanPassifRows(p.bilanPassif)));
  }
  children.push(pageBreak());

  // ── Compte de résultat ──
  children.push(heading("Compte de résultat", 1));
  children.push(muted(`${p.periodLabel ? `Période : ${p.periodLabel} · ` : ""}Présenté en euros`));
  children.push(new Paragraph({ children: [] }));
  if ((p.compteResultat ?? []).length) {
    children.push(financialTable(["", "Montant", "% CA"], cdrRowsM(p.compteResultat)));
  }

  // ── Analyse Création de valeur & Investissement ──
  const valueItems = p.valueCreationItems ?? [];
  const investItems = p.investmentItems ?? [];
  const cVal = p.constatsValueCreation ?? [];
  if (valueItems.length || investItems.length || cVal.length) {
    children.push(pageBreak());
    if (valueItems.length) {
      children.push(heading("Création de valeur & Rentabilité opérationnelle", 2, GOLD));
      children.push(...kpiTilesParagraphs(valueItems));
    }
    if (investItems.length) {
      children.push(heading("Investissement & Gestion du Besoin en Fonds de Roulement", 2, GOLD));
      children.push(...kpiTilesParagraphs(investItems));
    }
    if (cVal.length) {
      children.push(sectionCaps("Constats"));
      for (const c of cVal) children.push(constatParagraph(c.message, c.severity));
    }
  }

  // ── Analyse Financement & Rentabilité ──
  const finItems = p.financingItems ?? [];
  const profItems = p.profitabilityItems ?? [];
  const cFin = p.constatsFinancing ?? [];
  if (finItems.length || profItems.length || cFin.length) {
    children.push(pageBreak());
    if (finItems.length) {
      children.push(heading("Financement", 2, GOLD));
      children.push(...kpiTilesParagraphs(finItems));
    }
    if (profItems.length) {
      children.push(heading("Rentabilité", 2, GOLD));
      children.push(...kpiTilesParagraphs(profItems));
    }
    if (cFin.length) {
      children.push(sectionCaps("Constats"));
      for (const c of cFin) children.push(constatParagraph(c.message, c.severity));
    }
  }

  const doc = new Document({
    creator: "Vyzor",
    title: "Rapport Vyzor",
    sections: [{
      properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}
