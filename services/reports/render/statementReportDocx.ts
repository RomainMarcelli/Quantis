// File: services/reports/render/statementReportDocx.ts
// Role: rendu Word du rapport "statement" via la lib `docx`. Variante allégée
// du synthèse — Cover + Sommaire + (Bilan Actif + Passif) OU CdR seul.

import { Document, Packer, Paragraph, Table } from "docx";
import {
  heading, muted, pageBreak,
  financialTable, coverChildren, tocChildren,
} from "@/services/reports/render/_shared.docx";
import type {
  StatementReportPayload,
} from "@/services/reports/buildStatementReportPayload";
import type {
  BilanRow, CdrRow,
} from "@/services/reports/buildSyntheseReportPayload";

function bilanActifRows(rows: BilanRow[]) {
  return rows.map((r) => ({ label: r.label, kind: r.kind, indent: r.indent, values: [r.brut ?? "", r.amort ?? "", r.net ?? "", r.netN1 ?? ""] }));
}
function bilanPassifRows(rows: BilanRow[]) {
  return rows.map((r) => ({ label: r.label, kind: r.kind, indent: r.indent, values: [r.net ?? "", r.netN1 ?? ""] }));
}
function cdrRowsM(rows: CdrRow[]) {
  return rows.map((r) => ({ label: r.label, kind: r.kind, indent: r.indent, values: [r.montant ?? "", r.pctCa ?? ""] }));
}

export async function renderStatementDocx(p: StatementReportPayload): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];

  children.push(...coverChildren(p));
  children.push(...tocChildren(p.toc ?? []));

  if (p.statementKind === "bilan") {
    children.push(heading("Bilan — Actif", 1));
    children.push(muted(`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`));
    children.push(new Paragraph({ children: [] }));
    if ((p.bilanActif ?? []).length) {
      children.push(financialTable(["ACTIF", "Brut", "Amort. & Dép.", "Net", "Net N-1"], bilanActifRows(p.bilanActif)));
    }
    children.push(pageBreak());

    children.push(heading("Bilan — Passif", 1));
    children.push(muted(`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`));
    children.push(new Paragraph({ children: [] }));
    if ((p.bilanPassif ?? []).length) {
      children.push(financialTable(["PASSIF", "Net", "Net N-1"], bilanPassifRows(p.bilanPassif)));
    }
  } else {
    children.push(heading("Compte de résultat", 1));
    children.push(muted(`${p.periodLabel ? `Période : ${p.periodLabel} · ` : ""}Présenté en euros`));
    children.push(new Paragraph({ children: [] }));
    if ((p.compteResultat ?? []).length) {
      children.push(financialTable(["", "Montant", "% CA"], cdrRowsM(p.compteResultat)));
    }
  }

  const doc = new Document({
    creator: "Vyzor",
    title: "Rapport Vyzor — État financier",
    sections: [{
      properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}
