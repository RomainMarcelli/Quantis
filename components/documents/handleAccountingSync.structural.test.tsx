// File: components/documents/handleAccountingSync.structural.test.ts
// Test STRUCTUREL (env node, sans jsdom — cf. conventions repo) qui valide
// que `handleAccountingSync` du DocumentsView appelle la BONNE route, gère
// les erreurs HTTP de manière VISIBLE (FeedbackToast), et ne tombe pas dans
// le piège du try/finally sans gestion d'erreur (cf. bug avant fix BATCH_SYNC_LOADER_QUALITY §1).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = readFileSync(
  join(process.cwd(), "components/documents/DocumentsView.tsx"),
  "utf8",
);

/** Extrait le bloc d'une fonction async — du `async function NAME(` jusqu'à
 *  la fonction async suivante OU la fin du fichier. Tolérant aux variations
 *  d'indentation et de fin de fonction. */
function extractFn(name: string): string {
  const start = SOURCE.indexOf(`async function ${name}(`);
  if (start === -1) return "";
  const nextFn = SOURCE.indexOf("async function ", start + 1);
  const end = nextFn === -1 ? SOURCE.length : nextFn;
  return SOURCE.slice(start, end);
}

describe("DocumentsView.handleAccountingSync — fix sync silencieux", () => {
  const body = extractFn("handleAccountingSync");

  it("appelle la route unifiée /api/sync/trigger (pas l'ancienne /api/integrations/{provider}/sync)", () => {
    expect(body).toContain('"/api/sync/trigger"');
    expect(body).not.toMatch(/\/api\/integrations\/\$\{conn\.provider\}\/sync/);
  });

  it("inspecte response.ok pour distinguer succès / erreur (plus de await sans check)", () => {
    expect(body).toContain("response.ok");
    expect(body).toContain("response.status === 429");
  });

  it("remonte un toast de succès quand la sync est lancée", () => {
    expect(body).toMatch(/type:\s*"success"/);
    expect(body).toMatch(/setSyncToast/);
  });

  it("remonte un toast d'erreur quand la sync échoue (plus d'échec silencieux)", () => {
    // Plusieurs cas d'erreur doivent être couverts : pas de token, 429, !ok, throw.
    const errorOccurrences = body.match(/type:\s*"error"/g) ?? [];
    expect(errorOccurrences.length).toBeGreaterThanOrEqual(2);
  });

  it("passe companyId quand il est dispo (cohérence avec SyncTriggerButton)", () => {
    expect(body).toContain("companyId: activeCompanyId");
  });

  it("entoure le fetch d'un try/catch avec un setSyncToast en catch", () => {
    expect(body).toContain("try {");
    expect(body).toContain("} catch {");
    // Le catch doit poser un toast d'erreur (anti-bug "silencieux").
    const catchBlock = body.split("} catch {")[1] ?? "";
    expect(catchBlock).toContain("setSyncToast");
  });

  it("réinitialise actionBusy.syncing dans finally", () => {
    expect(body).toContain("finally");
    expect(body).toMatch(/syncing:\s*false/);
  });

  it("auto-dismiss du toast après 4 s (même pattern que SyncTriggerButton)", () => {
    expect(body).toContain("setTimeout(() => setSyncToast(null), 4000)");
  });
});

describe("DocumentsView — wiring du FeedbackToast", () => {
  it("FeedbackToast est importé", () => {
    expect(SOURCE).toContain('from "@/components/ui/FeedbackToast"');
  });

  it("Le toast est rendu en tête de section quand syncToast est non-null", () => {
    expect(SOURCE).toContain(
      '{syncToast ? <FeedbackToast type={syncToast.type} message={syncToast.message} /> : null}',
    );
  });
});
