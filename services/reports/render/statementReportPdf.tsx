// File: services/reports/render/statementReportPdf.tsx
// Role: rendu PDF du rapport "statement" (état financier seul), 100 % JS/TS.
// Variante allégée du synthèse : Cover + Sommaire + (Bilan Actif + Passif)
// OU Compte de résultat selon `statementKind`. Délègue toutes les briques
// communes à `_shared`.

import React from "react";
import { Document, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import {
  s, PageChrome, FinancialTable, CoverPage, TocPage,
  type TableRow,
} from "@/services/reports/render/_shared";
import type {
  StatementReportPayload,
} from "@/services/reports/buildStatementReportPayload";
import type {
  BilanRow, CdrRow,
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

function StatementDocument({ p }: { p: StatementReportPayload }) {
  const source = p.source?.providerLabel ?? "";
  const isBilan = p.statementKind === "bilan";
  return (
    <Document title="Rapport Vyzor — État financier" author="Vyzor">
      <CoverPage cover={p} />
      <TocPage companyName={p.companyName} source={source} reportDate={p.reportDate} items={p.toc ?? []} />

      {isBilan ? (
        <>
          <Page size="A4" style={s.page}>
            <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
            <Text style={s.h2}>Bilan — Actif</Text>
            <Text style={s.subtitle}>{`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`}</Text>
            <FinancialTable headers={["ACTIF", "Brut", "Amort. & Dép.", "Net", "Net N-1"]} rows={bilanActifRows(p.bilanActif ?? [])} />
          </Page>
          <Page size="A4" style={s.page}>
            <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
            <Text style={s.h2}>Bilan — Passif</Text>
            <Text style={s.subtitle}>{`Présenté en euros${p.periodEndLabel ? ` · Exercice clos le ${p.periodEndLabel}` : ""}`}</Text>
            <FinancialTable headers={["PASSIF", "Net", "Net N-1"]} rows={bilanPassifRows(p.bilanPassif ?? [])} />
          </Page>
        </>
      ) : (
        <Page size="A4" style={s.page}>
          <PageChrome companyName={p.companyName} source={source} reportDate={p.reportDate} />
          <Text style={s.h2}>Compte de résultat</Text>
          <Text style={s.subtitle}>{`${p.periodLabel ? `Période : ${p.periodLabel} · ` : ""}Présenté en euros`}</Text>
          <FinancialTable headers={["", "Montant", "% CA"]} rows={cdrRows(p.compteResultat ?? [])} />
        </Page>
      )}
    </Document>
  );
}

export async function renderStatementPdf(payload: StatementReportPayload): Promise<Buffer> {
  return renderToBuffer(<StatementDocument p={payload} />);
}
