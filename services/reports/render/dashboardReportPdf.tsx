// File: services/reports/render/dashboardReportPdf.tsx
// Role: rendu PDF du rapport "dashboard" — cover + sommaire + une section
// par tableau de bord sélectionné, avec ses widgets sérialisés (kpiCard,
// quantisScore, aiInsight/alertList/actionList, chart placeholder). 100 %
// JS/TS via `_shared`.

import React from "react";
import { Document, Page, Text, View, renderToBuffer, StyleSheet } from "@react-pdf/renderer";
import {
  C, s, scoreColor,
  PageChrome, CoverPage, TocPage,
} from "@/services/reports/render/_shared";
import type {
  DashboardReportPayload,
  DashboardSection,
  DashboardWidgetData,
} from "@/services/reports/buildDashboardReportPayload";

const ds = StyleSheet.create({
  widgetCard: {
    borderWidth: 0.7, borderColor: C.border, borderRadius: 4,
    padding: 10, marginBottom: 8,
  },
  widgetLabel: { color: C.muted, fontFamily: "Helvetica-Bold", fontSize: 8, textTransform: "uppercase", marginBottom: 3 },
  widgetValue: { fontFamily: "Helvetica-Bold", fontSize: 16, color: C.ink, marginBottom: 3 },
  widgetDesc: { color: C.muted, fontSize: 8.5, lineHeight: 1.35 },
  bullet: { flexDirection: "row", marginBottom: 3 },
  bulletDot: { color: C.gold, fontFamily: "Helvetica-Bold", marginRight: 6 },
  bulletText: { flex: 1, fontSize: 9.5, color: C.ink, lineHeight: 1.35 },
  sectionDesc: { color: C.muted, fontSize: 9, marginBottom: 10 },
  emptyNote: { color: C.muted, fontSize: 9, fontStyle: "italic" },
});

function Widget({ w }: { w: DashboardWidgetData }) {
  if (w.vizType === "kpiCard") {
    return (
      <View style={ds.widgetCard} wrap={false}>
        <Text style={ds.widgetLabel}>{w.label}</Text>
        <Text style={ds.widgetValue}>{w.valueLabel}</Text>
        {w.description ? <Text style={ds.widgetDesc}>{w.description}</Text> : null}
      </View>
    );
  }
  if (w.vizType === "quantisScore") {
    const sc = w.score;
    const col = scoreColor(sc);
    return (
      <View style={ds.widgetCard} wrap={false}>
        <Text style={ds.widgetLabel}>{w.label}</Text>
        <Text style={[ds.widgetValue, { color: col }]}>
          {sc !== null ? `${Math.round(sc)}/100` : "N/D"}
        </Text>
        {w.scoreLabel ? <Text style={[ds.widgetDesc, { color: col }]}>{w.scoreLabel}</Text> : null}
      </View>
    );
  }
  if (w.vizType === "aiInsight" || w.vizType === "alertList" || w.vizType === "actionList") {
    return (
      <View style={ds.widgetCard} wrap={false}>
        <Text style={ds.widgetLabel}>{w.label}</Text>
        {(w.items ?? []).map((it, i) => (
          <View key={i} style={ds.bullet}>
            <Text style={ds.bulletDot}>•</Text>
            <Text style={ds.bulletText}>{it}</Text>
          </View>
        ))}
      </View>
    );
  }
  // Charts → placeholder textuel (la visualisation reste dans l'app). Cast
  // pour aider TS au narrowing final (union à 4 branches multi-vizType).
  const chart = w as Extract<DashboardWidgetData, { placeholderNote: string }>;
  return (
    <View style={ds.widgetCard} wrap={false}>
      <Text style={ds.widgetLabel}>{chart.label}</Text>
      <Text style={ds.widgetDesc}>{chart.placeholderNote}</Text>
    </View>
  );
}

function Section({ section, companyName, source, reportDate }: {
  section: DashboardSection;
  companyName: string;
  source: string;
  reportDate: string;
}) {
  const widgets = section.widgets ?? [];
  return (
    <Page size="A4" style={s.page}>
      <PageChrome companyName={companyName} source={source} reportDate={reportDate} />
      <Text style={s.h2}>{section.title}</Text>
      {section.description ? <Text style={ds.sectionDesc}>{section.description}</Text> : null}
      {widgets.length === 0 ? (
        <Text style={ds.emptyNote}>Ce tableau de bord ne contient aucun widget exportable.</Text>
      ) : (
        widgets.map((w, i) => <Widget key={i} w={w} />)
      )}
    </Page>
  );
}

function DashboardDocument({ p }: { p: DashboardReportPayload }) {
  const source = p.source?.providerLabel ?? "";
  return (
    <Document title="Rapport Vyzor — Tableau de bord" author="Vyzor">
      <CoverPage cover={p} />
      <TocPage companyName={p.companyName} source={source} reportDate={p.reportDate} items={p.toc ?? []} />
      {(p.dashboards ?? []).map((section, i) => (
        <Section
          key={i}
          section={section}
          companyName={p.companyName}
          source={source}
          reportDate={p.reportDate}
        />
      ))}
    </Document>
  );
}

export async function renderDashboardPdf(payload: DashboardReportPayload): Promise<Buffer> {
  return renderToBuffer(<DashboardDocument p={payload} />);
}
