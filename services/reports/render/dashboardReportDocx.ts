// File: services/reports/render/dashboardReportDocx.ts
// Role: rendu Word du rapport "dashboard" — cover + sommaire + une section
// par tableau, avec ses widgets sérialisés.

import { Document, Packer, Paragraph, Table, TextRun } from "docx";
import {
  INK, GOLD,
  heading, sectionCaps, muted, pageBreak,
  coverChildren, tocChildren,
} from "@/services/reports/render/_shared.docx";
import type {
  DashboardReportPayload,
  DashboardSection,
  DashboardWidgetData,
} from "@/services/reports/buildDashboardReportPayload";

function scoreColorHex(score: number | null): string {
  if (score === null) return "9CA3AF";
  if (score >= 80) return "10B981";
  if (score >= 60) return "F59E0B";
  if (score >= 40) return "F97316";
  return "EF4444";
}

function widgetParagraphs(w: DashboardWidgetData): Paragraph[] {
  const out: Paragraph[] = [];
  if (w.vizType === "kpiCard") {
    out.push(sectionCaps(w.label));
    out.push(new Paragraph({ children: [new TextRun({ text: w.valueLabel ?? "", bold: true, size: 30, color: INK })] }));
    if (w.description) out.push(muted(w.description));
    return out;
  }
  if (w.vizType === "quantisScore") {
    out.push(sectionCaps(w.label));
    const txt = w.score !== null ? `${Math.round(w.score)}/100` : "N/D";
    const color = scoreColorHex(w.score);
    out.push(new Paragraph({ children: [new TextRun({ text: txt, bold: true, size: 30, color })] }));
    if (w.scoreLabel) out.push(muted(w.scoreLabel));
    return out;
  }
  if (w.vizType === "aiInsight" || w.vizType === "alertList" || w.vizType === "actionList") {
    out.push(sectionCaps(w.label));
    for (const it of w.items ?? []) {
      out.push(new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({ text: "• ", bold: true, color: GOLD }),
          new TextRun({ text: it, size: 20 }),
        ],
      }));
    }
    return out;
  }
  // Charts → placeholder textuel. Cast pour aider TS au narrowing final
  // (l'union DashboardWidgetData a 4 branches dont 2 multi-vizType).
  const chart = w as Extract<DashboardWidgetData, { placeholderNote: string }>;
  out.push(sectionCaps(chart.label));
  out.push(muted(chart.placeholderNote));
  return out;
}

function sectionParagraphs(section: DashboardSection): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  out.push(heading(section.title, 1));
  if (section.description) out.push(muted(section.description));
  out.push(new Paragraph({ children: [] }));

  const widgets = section.widgets ?? [];
  if (widgets.length === 0) {
    out.push(muted("Ce tableau de bord ne contient aucun widget exportable."));
  } else {
    for (const w of widgets) out.push(...widgetParagraphs(w));
  }
  return out;
}

export async function renderDashboardDocx(p: DashboardReportPayload): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];

  children.push(...coverChildren(p));
  children.push(...tocChildren(p.toc ?? []));

  const sections = p.dashboards ?? [];
  sections.forEach((sec, i) => {
    if (i > 0) children.push(pageBreak());
    children.push(...sectionParagraphs(sec));
  });

  const doc = new Document({
    creator: "Vyzor",
    title: "Rapport Vyzor — Tableau de bord",
    sections: [{
      properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}
