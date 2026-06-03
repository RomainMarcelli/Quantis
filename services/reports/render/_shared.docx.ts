// File: services/reports/render/_shared.docx.ts
// Role: briques Word (`docx` lib) partagées entre les 3 renderers (synthese,
// statement, dashboard). Palette + helpers (heading, sectionCaps, body,
// muted, cell, constatParagraph, financialTable) + factories cover/toc.

import {
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  ShadingType,
  PageBreak,
} from "docx";

// Palette (hex sans #) — miroir de theme.py.
export const GOLD = "C5A059";
export const INK = "0F172A";
export const MUTED = "6B7280";
export const GREEN = "10B981";
export const RED = "EF4444";
export const ORANGE = "F97316";
export const WHITE = "FFFFFF";
export const BG_SECTION = "F8FAFC";
export const BG_TOTAL = "FAF7F2";
export const BG_ALT = "FAFAFA";

export function signalColor(signal?: string): string {
  if (signal === "positive") return GREEN;
  if (signal === "risk") return RED;
  if (signal === "warning") return ORANGE;
  return INK;
}

export function heading(text: string, level: 1 | 2 | 3, color = INK): Paragraph {
  const size = level === 1 ? 40 : level === 2 ? 28 : 22; // demi-points
  return new Paragraph({
    spacing: { after: 80 },
    children: [new TextRun({ text, bold: true, color, size })],
  });
}

export function sectionCaps(text: string): Paragraph {
  return new Paragraph({
    spacing: { before: 160, after: 40 },
    children: [new TextRun({ text: text.toUpperCase(), bold: true, size: 18, color: GOLD })],
  });
}

export function body(text: string, size = 20, color = INK): Paragraph {
  return new Paragraph({ children: [new TextRun({ text, size, color })] });
}

export function muted(text: string, size = 18): Paragraph {
  return new Paragraph({ children: [new TextRun({ text, size, color: MUTED })] });
}

export function pageBreak(): Paragraph {
  return new Paragraph({ children: [new PageBreak()] });
}

export function constatParagraph(message: string, severity: string): Paragraph {
  const color =
    severity === "positive" ? GREEN : severity === "risk" ? RED : severity === "warning" ? ORANGE : GOLD;
  return new Paragraph({
    spacing: { after: 40 },
    children: [
      new TextRun({ text: "● ", bold: true, color }),
      new TextRun({ text: message, size: 20 }),
    ],
  });
}

export function cell(
  text: string,
  opts: { bold?: boolean; color?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; bg?: string; size?: number } = {},
): TableCell {
  return new TableCell({
    shading: opts.bg ? { type: ShadingType.CLEAR, color: "auto", fill: opts.bg } : undefined,
    children: [
      new Paragraph({
        alignment: opts.align,
        children: [new TextRun({ text, bold: opts.bold, color: opts.color ?? INK, size: opts.size ?? 19 })],
      }),
    ],
  });
}

/** Tableau comptable : header doré, sections / totaux ombrés, alternance. */
export function financialTable(
  headers: string[],
  rows: Array<{ label: string; kind?: string; indent?: number; values: string[] }>,
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map((h, i) =>
      cell(h, {
        bold: true, color: WHITE, bg: GOLD, size: 18,
        align: i === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT,
      }),
    ),
  });
  const bodyRows = rows.map((r, ri) => {
    const bold = r.kind === "section" || r.kind === "total" || r.kind === "grand_total";
    let bg: string | undefined;
    if (r.kind === "section") bg = BG_SECTION;
    else if (r.kind === "total" || r.kind === "grand_total") bg = BG_TOTAL;
    else if (ri % 2 === 0) bg = BG_ALT;
    const indentPrefix = "    ".repeat(r.indent ?? 0);
    return new TableRow({
      children: [
        cell(indentPrefix + r.label, { bold, bg, align: AlignmentType.LEFT }),
        ...r.values.map((v) => cell(v, { bold, bg, align: AlignmentType.RIGHT })),
      ],
    });
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

// ─── Cover + Toc partagés ───────────────────────────────────────────────────

export type CoverData = {
  companyName: string;
  reportTitle: string;
  reportDate?: string;
  periodLabel?: string;
  source?: { providerLabel?: string } | null;
  companyInfo?: {
    legalForm?: string;
    capital?: string;
    address?: string;
    postalCode?: string;
    city?: string;
    rcs?: string;
  };
};

export function coverChildren(cover: CoverData): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const ci = cover.companyInfo ?? {};

  out.push(new Paragraph({ children: [new TextRun({ text: "VYZOR", bold: true, size: 72, color: GOLD })] }));
  out.push(new Paragraph({ children: [new TextRun({ text: "INTELLIGENCE FINANCIÈRE POUR PME", bold: true, size: 18, color: GOLD })] }));
  out.push(new Paragraph({ children: [] }));
  out.push(heading(cover.companyName, 1));

  const legalLines: string[] = [];
  if (ci.legalForm && ci.capital) legalLines.push(`${ci.legalForm} au capital de ${ci.capital}`);
  else if (ci.legalForm) legalLines.push(ci.legalForm);
  if (ci.address) legalLines.push(`Siège social : ${ci.address}`);
  if (ci.postalCode || ci.city) legalLines.push([ci.postalCode, ci.city].filter(Boolean).join(" "));
  if (ci.rcs) legalLines.push(ci.rcs);
  for (const l of legalLines) out.push(body(l, 20));

  out.push(new Paragraph({ children: [] }));
  out.push(heading(cover.reportTitle, 2));
  if (cover.periodLabel) out.push(muted(`Période : ${cover.periodLabel}`));
  if (cover.reportDate) out.push(muted(`Généré le ${cover.reportDate}`));
  out.push(new Paragraph({ children: [] }));
  out.push(muted("Document confidentiel — Usage réservé au dirigeant et à son expert-comptable."));
  const src = cover.source?.providerLabel;
  if (src) out.push(muted(`Source : ${src} · Moteur Vyzor (audit-grade, déterministe)`, 16));
  out.push(pageBreak());
  return out;
}

export type TocItem = { num: number; title: string; description?: string; page: number };

export function tocChildren(items: TocItem[], title = "Sommaire"): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  out.push(heading(title, 1));
  out.push(new Paragraph({ children: [] }));
  for (const t of items) {
    out.push(new Paragraph({
      children: [
        new TextRun({ text: `${String(t.num).padStart(2, "0")}  `, bold: true, color: GOLD, size: 20 }),
        new TextRun({ text: t.title, bold: true, size: 22 }),
        new TextRun({ text: `\t${t.page}`, bold: true, size: 22 }),
      ],
    }));
    if (t.description) out.push(muted(`   ${t.description}`));
  }
  out.push(pageBreak());
  return out;
}
