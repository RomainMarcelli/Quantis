// File: lib/reports/reportErrorMessage.ts
// Role: traduit l'objet d'erreur typé renvoyé par les helpers de download
// (downloadFinancialReport / downloadStatementReport / downloadDashboardReport)
// en message FR lisible. Source unique pour que la modale d'export
// (ExportLoadingModal) et les anciens affichages inline restent cohérents.

/** Forme minimale partagée par les unions d'erreur des helpers /api/reports/*. */
export type ReportErrorLike = {
  kind: "unauthenticated" | "http" | "network" | string;
  message?: string;
};

export function describeReportError(err: ReportErrorLike): string {
  switch (err.kind) {
    case "http":
      return err.message?.trim()
        ? err.message
        : "Le serveur a renvoyé une erreur pendant la génération.";
    case "network":
      return "Erreur réseau. Vérifiez votre connexion et réessayez.";
    case "unauthenticated":
      return "Session expirée. Reconnectez-vous, puis réessayez.";
    default:
      return "Une erreur est survenue lors de l'export.";
  }
}
