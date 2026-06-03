// File: services/reports/render/syntheseReportPdf.tsx
// Role: rendu PDF du rapport "synthèse" (8 pages), 100 % JS/TS via
// @react-pdf/renderer. Délègue les briques communes (palette, Cover, Toc,
// PageChrome, FinancialTable, ConstatList) au module `_shared`.

import React from "react";
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import {
  C, s,
  scoreColor, pillarColor, valueColorForSignal,
  PageChrome, SectionCaps, ConstatList, FinancialTable, CoverPage, TocPage,
  type TableRow,
} from "@/services/reports/render/_shared";
import type {
  SyntheseReportPayload,
  BilanRow,
  CdrRow,
} from "@/services/reports/buildSyntheseReportPayload";

function bilanActifRows(rows: BilanRow[]): TableRow[] {
  return rows.map((r) => ({
    label: r.label, kind: r.kind, indent: r.indent,
    values: [r.brut ?? "", r.amort ?? "", r.net ?? "", r.netN1 ?? ""],
  }));
}
function bilanPassifRows(rows: BilanRow[]): TableRow[] {
  return rows.map((r) => ({
    label: r.label, kind: r.kind, indent: r.indent,
    values: [r.net ?? "", r.netN1 ?? ""],
  }));
}
function cdrRows(rows: CdrRow[]): TableRow[] {
  return rows.map((r) => ({
    label: r.label, kind: r.kind, indent: r.indent,
    values: [r.montant ?? "", r.pctCa ?? ""],
  }));
}

function AnalyseTiles({ items }: { items: SyntheseReportPayload["valueCreationItems"] }) {
  return (
    <View style={s.kpiGrid}>
      {items.map((it, i) => (
        <View key={i} style={s.kpiTile} wrap={false}>
          <View style={s.kpiTileInner}>
            <Text style={s.analyseTileLabel}>{it.label}</Text>
            <Text style={[s.analyseTileValue, { color: valueColorForSignal(it.signal) }]}>{it.valueLabel}</Text>
            {it.description ? <Text style={s.analyseTileDesc}>{it.description}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const scoreStyles = {
  scoreRow: { flexDirection: "row" as const, marginTop: 6, marginBottom: 14 },
  medallion: {
    width: 110, height: 110, borderRadius: 55, borderWidth: 6,
    alignItems: "center" as const, justifyContent: "center" as const, marginRight: 22,
  },
  value: { fontFamily: "Helvetica-Bold", fontSize: 26, color: C.ink },
  outOf: { fontSize: 9, color: C.muted },
  label: { fontFamily: "Helvetica-Bold", fontSize: 10, marginTop: 2 },
  pillars: { flex: 1, justifyContent: "center" as const },
  pillarRow: { marginBottom: 8 },
  pillarHead: { flexDirection: "row" as const, justifyContent: "space-between" as const, marginBottom: 2 },
  pillarLabel: { fontSize: 9, color: C.softInk },
  pillarVal: { fontSize: 9, fontFamily: "Helvetica-Bold", color: C.ink },
  track: { height: 6, backgroundColor: C.border, borderRadius: 3 },
  fill: { height: 6, borderRadius: 3 },
  progressOuter: { height: 10, backgroundColor: C.border, borderRadius: 5, marginVertical: 4 },
  progressInner: { height: 10, borderRadius: 5 },
};

function SyntheseDocument({ p }: { p: SyntheseReportPayload }) {
  const source = p.source?.providerLabel ?? "";
  const score = p.score?.value ?? null;
  const sColor = scoreColor(score);

  const ci = p.companyInfo ?? {};
  const bandItems: string[] = [];
  if (ci.nafCode) bandItems.push(ci.nafLabel ? `NAF : ${ci.nafCode} — ${ci.nafLabel}` : `NAF : ${ci.nafCode}`);
  if (ci.effectif !== undefined && ci.effectif !== null) {
    bandItems.push(ci.effectifBracket ? `Effectif : ${ci.effectif} (${ci.effectifBracket})` : `Effectif : ${ci.effectif}`);
  }
  if (p.periodLabel) bandItems.push(`Exercice : ${p.periodLabel}`);

  const keyKpis = (p.keyKpis ?? []).filter((k) => k.valueLabel);
  const be = p.breakeven ?? {};
  const ratioPct = be.ratio !== null && be.ratio !== undefined ? Math.round(be.ratio * 100) : null;

  const hasValuePage =
    (p.valueCreationItems ?? []).length > 0 ||
    (p.investmentItems ?? []).length > 0 ||
    (p.constatsValueCreation ?? []).length > 0;
  const hasFinancePage =
    (p.financingItems ?? []).length > 0 ||
    (p.profitabilityItems ?? []).length > 0 ||
    (p.constatsFinancing ?? []).length > 0;

  return (
    <Document title="Rapport Vyzor" author="Vyzor">
      <CoverPage cover={p} />
      <TocPage companyName={p.companyName} source={source} reportDate={p.reportDate} items={p.toc ?? []} />

      {/* Page 3 — Synthèse Vyzor */}
      <Page size="A4" style={s.page}>
        <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
        <Text style={s.h2}>Synthèse Vyzor</Text>
        {bandItems.length > 0 ? (
          <View style={{ backgroundColor: C.goldLight, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 3, marginBottom: 12, flexDirection: "row", flexWrap: "wrap" }}>
            {bandItems.map((b, i) => <Text key={i} style={{ color: C.muted, fontSize: 8.5, marginRight: 14 }}>{b}</Text>)}
          </View>
        ) : null}

        {p.score?.verdict ? <Text style={[s.bodyLg, { marginBottom: 4 }]}>{p.score.verdict}</Text> : null}
        {p.score?.variation?.text ? (
          <Text style={[s.muted, {
            color: p.score.variation.severity === "positive" ? C.green
              : p.score.variation.severity === "risk" ? C.red : C.muted,
          }]}>{p.score.variation.text}</Text>
        ) : null}

        <View style={scoreStyles.scoreRow}>
          <View style={[scoreStyles.medallion, { borderColor: sColor }]}>
            <Text style={scoreStyles.value}>{score !== null ? Math.round(score) : "N/D"}</Text>
            {score !== null ? <Text style={scoreStyles.outOf}>/ 100</Text> : null}
            <Text style={[scoreStyles.label, { color: sColor }]}>{p.score?.label ?? ""}</Text>
          </View>
          <View style={scoreStyles.pillars}>
            {(p.score?.piliers ?? []).map((pil, i) => {
              const v = pil.value ?? 0;
              return (
                <View key={i} style={scoreStyles.pillarRow}>
                  <View style={scoreStyles.pillarHead}>
                    <Text style={scoreStyles.pillarLabel}>{pil.label}</Text>
                    <Text style={scoreStyles.pillarVal}>{pil.valueLabel ?? "N/D"}</Text>
                  </View>
                  <View style={scoreStyles.track}>
                    <View style={[scoreStyles.fill, { width: `${Math.max(0, Math.min(100, v))}%`, backgroundColor: pillarColor(pil.value) }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {ratioPct !== null && be.caLabel && be.pointMortLabel ? (
          <View>
            <SectionCaps>Seuil de rentabilité</SectionCaps>
            <View style={scoreStyles.progressOuter}>
              <View style={[scoreStyles.progressInner, {
                width: `${Math.max(0, Math.min(100, ratioPct))}%`,
                backgroundColor: (be.ratio ?? 0) >= 1 ? C.green : C.red,
              }]} />
            </View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
              <Text style={s.muted}>{`CA : ${be.caLabel}`}</Text>
              <Text style={s.muted}>{`Point mort : ${be.pointMortLabel}`}</Text>
            </View>
            <Text style={s.body}>
              {(be.ratio ?? 0) < 1
                ? `${ratioPct} % du point mort atteint — écart de ${be.ecartLabel} à combler`
                : `${ratioPct} % du point mort — point mort dépassé de ${be.ecartLabel}`}
            </Text>
          </View>
        ) : null}

        {p.executiveSummary ? (
          <View>
            <SectionCaps>Résumé exécutif</SectionCaps>
            <Text style={s.body}>{p.executiveSummary}</Text>
          </View>
        ) : null}

        {keyKpis.length > 0 ? (
          <View>
            <SectionCaps>Indicateurs clés</SectionCaps>
            <View style={s.kpiGrid}>
              {keyKpis.map((k, i) => (
                <View key={i} style={s.kpiTile} wrap={false}>
                  <View style={s.kpiTileInner}>
                    <Text style={s.kpiLabel}>{k.label}</Text>
                    <Text style={[s.kpiValue, { color: valueColorForSignal(k.signal) }]}>{k.valueLabel}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {(p.constats ?? []).length > 0 ? (
          <View>
            <SectionCaps>Constats</SectionCaps>
            <ConstatList items={p.constats} />
          </View>
        ) : null}
      </Page>

      {/* Page 4 — Bilan Actif */}
      <Page size="A4" style={s.page}>
        <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
        <Text style={s.h2}>Bilan — Actif</Text>
        <Text style={s.subtitle}>{`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`}</Text>
        <FinancialTable headers={["ACTIF", "Brut", "Amort. & Dép.", "Net", "Net N-1"]} rows={bilanActifRows(p.bilanActif ?? [])} />
      </Page>

      {/* Page 5 — Bilan Passif */}
      <Page size="A4" style={s.page}>
        <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
        <Text style={s.h2}>Bilan — Passif</Text>
        <Text style={s.subtitle}>{`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`}</Text>
        <FinancialTable headers={["PASSIF", "Net", "Net N-1"]} rows={bilanPassifRows(p.bilanPassif ?? [])} />
      </Page>

      {/* Page 6 — Compte de résultat */}
      <Page size="A4" style={s.page}>
        <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
        <Text style={s.h2}>Compte de résultat</Text>
        <Text style={s.subtitle}>{`${p.periodLabel ? `Période : ${p.periodLabel} · ` : ""}Présenté en euros`}</Text>
        <FinancialTable headers={["", "Montant", "% CA"]} rows={cdrRows(p.compteResultat ?? [])} />
      </Page>

      {/* Page 7 — Analyse Création de valeur & Investissement */}
      {hasValuePage ? (
        <Page size="A4" style={s.page}>
          <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
          <Text style={s.h2}>Analyse — Création de valeur & Investissement</Text>
          {(p.valueCreationItems ?? []).length > 0 ? (
            <View>
              <SectionCaps>Création de valeur & Rentabilité opérationnelle</SectionCaps>
              <AnalyseTiles items={p.valueCreationItems} />
            </View>
          ) : null}
          {(p.investmentItems ?? []).length > 0 ? (
            <View>
              <SectionCaps>Investissement & Gestion du BFR</SectionCaps>
              <AnalyseTiles items={p.investmentItems} />
            </View>
          ) : null}
          {(p.constatsValueCreation ?? []).length > 0 ? (
            <View>
              <SectionCaps>Constats</SectionCaps>
              <ConstatList items={p.constatsValueCreation} />
            </View>
          ) : null}
        </Page>
      ) : null}

      {/* Page 8 — Analyse Financement & Rentabilité */}
      {hasFinancePage ? (
        <Page size="A4" style={s.page}>
          <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
          <Text style={s.h2}>Analyse — Financement & Rentabilité</Text>
          {(p.financingItems ?? []).length > 0 ? (
            <View>
              <SectionCaps>Financement</SectionCaps>
              <AnalyseTiles items={p.financingItems} />
            </View>
          ) : null}
          {(p.profitabilityItems ?? []).length > 0 ? (
            <View>
              <SectionCaps>Rentabilité</SectionCaps>
              <AnalyseTiles items={p.profitabilityItems} />
            </View>
          ) : null}
          {(p.constatsFinancing ?? []).length > 0 ? (
            <View>
              <SectionCaps>Constats</SectionCaps>
              <ConstatList items={p.constatsFinancing} />
            </View>
          ) : null}
        </Page>
      ) : null}
    </Document>
  );
}

export async function renderSynthesePdf(payload: SyntheseReportPayload): Promise<Buffer> {
  return renderToBuffer(<SyntheseDocument p={payload} />);
}
