// File: services/reports/render/_shared.tsx
// Role: briques PDF (@react-pdf/renderer) partagées entre les 3 renderers
// (synthese, statement, dashboard). Palette DA Vyzor + composants
// Cover/Toc/PageChrome/FinancialTable/Constats/SectionCaps. Tous les
// rendus PDF passent par ce module pour rester cohérents (un seul endroit
// pour faire évoluer la DA).

import React from "react";
import { Page, Text, View, StyleSheet } from "@react-pdf/renderer";

// ─── Palette (miroir de services/reports/python/theme.py) ───────────────────
export const C = {
  gold: "#C5A059",
  goldSoft: "#E5C580",
  goldLight: "#FAF7F2",
  ink: "#0F172A",
  softInk: "#27272A",
  muted: "#6B7280",
  light: "#9CA3AF",
  paper: "#FFFFFF",
  cream: "#FDFCFA",
  surface: "#F8FAFC",
  rowAlt: "#FAFAFA",
  border: "#E5E7EB",
  green: "#10B981",
  greenBg: "#ECFDF5",
  yellow: "#F59E0B",
  orange: "#F97316",
  orangeBg: "#FFF7ED",
  red: "#EF4444",
  redBg: "#FEF2F2",
};

export function scoreColor(score: number | null): string {
  if (score === null) return C.light;
  if (score >= 80) return C.green;
  if (score >= 60) return C.yellow;
  if (score >= 40) return C.orange;
  return C.red;
}

export function pillarColor(value: number | null | undefined): string {
  if (value === null || value === undefined) return C.light;
  if (value >= 80) return C.green;
  if (value >= 60) return C.yellow;
  if (value >= 40) return C.orange;
  return C.red;
}

export function signalPalette(severity: string): { stripe: string; bg: string } {
  if (severity === "positive") return { stripe: C.green, bg: C.greenBg };
  if (severity === "warning") return { stripe: C.orange, bg: C.orangeBg };
  if (severity === "info") return { stripe: C.gold, bg: C.goldLight };
  return { stripe: C.red, bg: C.redBg }; // risk
}

export function valueColorForSignal(signal?: string): string {
  if (signal === "positive") return C.green;
  if (signal === "risk") return C.red;
  if (signal === "warning") return C.orange;
  return C.ink;
}

// ─── Styles partagés ────────────────────────────────────────────────────────
export const s = StyleSheet.create({
  page: {
    paddingTop: 64,
    paddingBottom: 54,
    paddingHorizontal: 48,
    fontFamily: "Helvetica",
    fontSize: 10,
    color: C.ink,
    backgroundColor: C.paper,
  },
  coverPage: {
    padding: 48,
    fontFamily: "Helvetica",
    fontSize: 10,
    color: C.ink,
    backgroundColor: C.cream,
  },
  goldBandTop: { position: "absolute", top: 0, left: 0, right: 0, height: 13, backgroundColor: C.gold },
  goldBandBottom: { position: "absolute", bottom: 0, left: 0, right: 0, height: 7, backgroundColor: C.gold },
  header: { position: "absolute", top: 0, left: 0, right: 0, height: 5, backgroundColor: C.gold },
  headerRow: {
    position: "absolute", top: 22, left: 48, right: 48,
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
  },
  headerBrand: { color: C.gold, fontFamily: "Helvetica-Bold", fontSize: 11 },
  headerMeta: { color: C.muted, fontSize: 9 },
  headerRule: { position: "absolute", top: 40, left: 48, right: 48, borderBottomWidth: 0.5, borderBottomColor: C.border },
  footer: {
    position: "absolute", bottom: 26, left: 48, right: 48,
    color: C.muted, fontSize: 7,
  },

  coverBrand: { color: C.gold, fontFamily: "Helvetica-Bold", fontSize: 44, marginBottom: 2 },
  coverTagline: { color: C.gold, fontFamily: "Helvetica-Bold", fontSize: 10, letterSpacing: 1 },
  goldRule: { height: 2, backgroundColor: C.gold, marginVertical: 16 },
  coverCompany: { color: C.ink, fontFamily: "Helvetica-Bold", fontSize: 32, marginBottom: 8 },
  coverMeta: { color: C.softInk, fontSize: 10, lineHeight: 1.4 },
  titleBlock: {
    backgroundColor: C.goldLight,
    borderLeftWidth: 4, borderLeftColor: C.gold,
    paddingVertical: 14, paddingHorizontal: 16, marginTop: 28,
  },
  reportTitle: { color: C.ink, fontFamily: "Helvetica-Bold", fontSize: 18, marginBottom: 4 },
  reportMeta: { color: C.softInk, fontSize: 9.5, lineHeight: 1.4 },

  h2: { color: C.ink, fontFamily: "Helvetica-Bold", fontSize: 18, marginBottom: 6 },
  subtitle: { color: C.muted, fontSize: 11, marginBottom: 6 },
  sectionCaps: { color: C.gold, fontFamily: "Helvetica-Bold", fontSize: 10, marginTop: 10, marginBottom: 4, textTransform: "uppercase" },
  body: { color: C.ink, fontSize: 10, lineHeight: 1.4 },
  bodyLg: { color: C.ink, fontSize: 11, lineHeight: 1.45 },
  muted: { color: C.muted, fontSize: 8.5, lineHeight: 1.35 },

  // Tables comptables
  tRow: { flexDirection: "row" },
  tHeadCell: { backgroundColor: C.gold, color: C.paper, fontFamily: "Helvetica-Bold", fontSize: 8.5, paddingVertical: 5, paddingHorizontal: 6 },
  tCell: { fontSize: 9, paddingVertical: 3.5, paddingHorizontal: 6 },
  tLabel: { flex: 1 },
  tNum: { width: 80, textAlign: "right" },

  // Constats
  constat: { flexDirection: "row", marginBottom: 6, borderRadius: 3, overflow: "hidden" },
  constatStripe: { width: 4 },
  constatBody: { flex: 1, paddingVertical: 6, paddingHorizontal: 8 },
  constatText: { fontSize: 9, lineHeight: 1.35, color: C.ink },

  // Tuiles KPI (synthese + dashboard)
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 },
  kpiTile: { width: "33.33%", paddingHorizontal: 4, marginBottom: 8 },
  kpiTileInner: { borderWidth: 0.7, borderColor: C.border, borderRadius: 4, padding: 8, minHeight: 48 },
  kpiLabel: { color: C.muted, fontFamily: "Helvetica-Bold", fontSize: 7.5, marginBottom: 3, textTransform: "uppercase" },
  kpiValue: { fontFamily: "Helvetica-Bold", fontSize: 14 },

  // Tuiles "analyse" (1-col, avec description)
  analyseTileLabel: { fontFamily: "Helvetica-Bold", fontSize: 8, color: C.muted, textTransform: "uppercase" },
  analyseTileValue: { fontFamily: "Helvetica-Bold", fontSize: 13 },
  analyseTileDesc: { fontSize: 8.5, color: C.muted, lineHeight: 1.3, marginTop: 1 },
});

// ─── Types communs ──────────────────────────────────────────────────────────
export type CoverProps = {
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

export type TocItem = { num: number; title: string; description?: string; page: number };

export type Constat = { severity: string; message: string };

export type TableRow = { label: string; kind?: string; indent?: number; values: string[] };

// ─── Composants partagés ────────────────────────────────────────────────────

export function PageChrome({ companyName, source, reportDate }: {
  companyName: string;
  source: string;
  reportDate: string;
}) {
  const footerParts = ["Rapport généré par Vyzor"];
  if (reportDate) footerParts.push(`le ${reportDate}`);
  if (source) footerParts.push(`Source : ${source}`);
  footerParts.push("Moteur de calcul audit-grade, déterministe. Templates factuels.");
  return (
    <>
      <View style={s.header} fixed />
      <View style={s.headerRow} fixed>
        <Text style={s.headerBrand}>VYZOR</Text>
        <Text
          style={s.headerMeta}
          render={({ pageNumber, totalPages }) =>
            `${companyName} · Page ${pageNumber} / ${totalPages}`
          }
        />
      </View>
      <View style={s.headerRule} fixed />
      <Text style={s.footer} fixed>{footerParts.join(". ") + "."}</Text>
    </>
  );
}

export function SectionCaps({ children }: { children: string }) {
  return <Text style={s.sectionCaps}>{children}</Text>;
}

export function ConstatList({ items }: { items: Constat[] }) {
  return (
    <>
      {items.map((c, i) => {
        const pal = signalPalette(c.severity);
        return (
          <View key={i} style={[s.constat, { backgroundColor: pal.bg }]} wrap={false}>
            <View style={[s.constatStripe, { backgroundColor: pal.stripe }]} />
            <View style={s.constatBody}>
              <Text style={s.constatText}>{c.message}</Text>
            </View>
          </View>
        );
      })}
    </>
  );
}

export function FinancialTable({ headers, rows }: { headers: string[]; rows: TableRow[] }) {
  if (rows.length === 0) return null;
  return (
    <View>
      <View style={s.tRow} wrap={false}>
        {headers.map((h, i) => (
          <Text key={i} style={[s.tHeadCell, i === 0 ? s.tLabel : s.tNum]}>{h}</Text>
        ))}
      </View>
      {rows.map((r, ri) => {
        const isSection = r.kind === "section";
        const isTotal = r.kind === "total";
        const isGrand = r.kind === "grand_total";
        const bold = isSection || isTotal || isGrand;
        let bg: string | undefined;
        if (isSection) bg = C.surface;
        else if (isTotal || isGrand) bg = C.goldLight;
        else if (ri % 2 === 0) bg = C.rowAlt;
        const indentPad = 6 + (r.indent ?? 0) * 12;
        return (
          <View key={ri} style={[s.tRow, bg ? { backgroundColor: bg } : {}]} wrap={false}>
            <Text style={[s.tCell, s.tLabel, { paddingLeft: indentPad }, bold ? { fontFamily: "Helvetica-Bold" } : {}]}>
              {r.label}
            </Text>
            {r.values.map((v, ci) => (
              <Text key={ci} style={[s.tCell, s.tNum, bold ? { fontFamily: "Helvetica-Bold" } : {}]}>{v}</Text>
            ))}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Page de couverture commune (cream + bandes or + wordmark VYZOR). Pas de
 * chrome de page courante (cover dédiée). Utilisée par synthese / statement /
 * dashboard.
 */
export function CoverPage({ cover }: { cover: CoverProps }) {
  const ci = cover.companyInfo ?? {};
  const legalLines: string[] = [];
  if (ci.legalForm && ci.capital) legalLines.push(`${ci.legalForm} au capital de ${ci.capital}`);
  else if (ci.legalForm) legalLines.push(ci.legalForm);
  if (ci.address) legalLines.push(`Siège social : ${ci.address}`);
  if (ci.postalCode || ci.city) legalLines.push([ci.postalCode, ci.city].filter(Boolean).join(" "));
  if (ci.rcs) legalLines.push(ci.rcs);
  const source = cover.source?.providerLabel ?? "";
  return (
    <Page size="A4" style={s.coverPage}>
      <View style={s.goldBandTop} fixed />
      <View style={s.goldBandBottom} fixed />
      <Text style={s.coverBrand}>VYZOR</Text>
      <Text style={s.coverTagline}>INTELLIGENCE FINANCIÈRE POUR PME</Text>
      <View style={[s.goldRule, { width: "35%" }]} />
      <Text style={s.coverCompany}>{cover.companyName}</Text>
      {legalLines.map((l, i) => <Text key={i} style={s.coverMeta}>{l}</Text>)}
      <View style={s.titleBlock}>
        <Text style={s.reportTitle}>{cover.reportTitle}</Text>
        {cover.periodLabel ? <Text style={s.reportMeta}>{`Période : ${cover.periodLabel}`}</Text> : null}
        {cover.reportDate ? <Text style={s.reportMeta}>{`Généré le ${cover.reportDate}`}</Text> : null}
      </View>
      <View style={{ marginTop: "auto" }}>
        <View style={[s.goldRule, { height: 0.8, marginBottom: 6 }]} />
        <Text style={s.reportMeta}>Document confidentiel — Usage réservé au dirigeant et à son expert-comptable.</Text>
        {source ? <Text style={s.muted}>{`Source : ${source} · Moteur Vyzor (audit-grade, déterministe)`}</Text> : null}
      </View>
    </Page>
  );
}

/**
 * Page Sommaire (numéro + titre + page + description optionnelle). Commune
 * aux 3 modes.
 */
export function TocPage({
  companyName, source, reportDate, items, title = "Sommaire",
}: {
  companyName: string;
  source: string;
  reportDate: string;
  items: TocItem[];
  title?: string;
}) {
  return (
    <Page size="A4" style={s.page}>
      <PageChrome companyName={companyName} source={source} reportDate={reportDate} />
      <Text style={s.h2}>{title}</Text>
      <View style={{ marginTop: 10 }}>
        {items.map((t, i) => (
          <View key={i} style={{ marginBottom: 10 }} wrap={false}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text>
                <Text style={{ color: C.gold, fontFamily: "Helvetica-Bold" }}>{String(t.num).padStart(2, "0")}  </Text>
                <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 11 }}>{t.title}</Text>
              </Text>
              <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 11 }}>{t.page}</Text>
            </View>
            {t.description ? <Text style={[s.muted, { marginLeft: 18 }]}>{t.description}</Text> : null}
          </View>
        ))}
      </View>
    </Page>
  );
}
