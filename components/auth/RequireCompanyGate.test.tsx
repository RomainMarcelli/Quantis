// File: components/auth/RequireCompanyGate.test.tsx
// Role: tests du guard RequireCompanyGate.
//
// Couvre :
//   1. Rendu SSR du loader (status initial "checking") — children non rendu.
//   2. `verifyHasCompany()` exporté : 8 cas comportementaux (granted /
//      denied selon les variantes de réponse de /api/companies/has-any).
//   3. Cache module-level "only-positive" (true mis en cache, false non).
//   4. Tests structurels anti-régression : présence du JSX tag sur les
//      pages gardées, absence sur celles à exclure (anti-boucle),
//      ABSENCE de fail-open patterns dans le code du guard.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/services/auth", () => ({
  firebaseAuthGateway: {
    getIdToken: vi.fn(async () => "fake-token"),
  },
}));

vi.mock("@/lib/firebase", () => ({
  firebaseAuth: { onAuthStateChanged: vi.fn(() => () => {}) },
  firestoreDb: {},
}));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  getDoc: vi.fn(async () => ({ data: () => ({ accountType: "company_owner" }) })),
}));

import {
  RequireCompanyGate,
  clearHasCompanyCache,
  verifyHasCompany,
} from "@/components/auth/RequireCompanyGate";
import { firebaseAuthGateway } from "@/services/auth";

const ROOT = path.resolve(__dirname, "..", "..");

function readPage(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

function mockFetchOnce(spec: {
  ok?: boolean;
  status?: number;
  json?: unknown;
  jsonThrows?: boolean;
  fetchThrows?: boolean;
}): void {
  const fetchSpy = vi.fn(async () => {
    if (spec.fetchThrows) throw new Error("network");
    return {
      ok: spec.ok ?? true,
      status: spec.status ?? 200,
      json: async () => {
        if (spec.jsonThrows) throw new Error("bad json");
        return spec.json ?? { hasCompany: true };
      },
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchSpy);
}

// ─── Rendu initial ──────────────────────────────────────────────────────

describe("RequireCompanyGate — rendu initial", () => {
  beforeEach(() => clearHasCompanyCache());

  it("affiche le VyzorLoader pendant le check (status checking), children NON rendu", () => {
    const html = renderToStaticMarkup(
      <RequireCompanyGate>
        <p>protégé</p>
      </RequireCompanyGate>
    );
    expect(html).not.toContain("protégé");
    // Le loader par défaut est le VyzorLoader — détectable via le logo
    // et le role status.
    expect(html).toMatch(/LogoV3\.png/);
    expect(html).toContain('role="status"');
  });

  it("accepte un loadingFallback custom", () => {
    const html = renderToStaticMarkup(
      <RequireCompanyGate loadingFallback={<p>custom-loader</p>}>
        <p>protégé</p>
      </RequireCompanyGate>
    );
    expect(html).toContain("custom-loader");
    expect(html).not.toContain("protégé");
  });
});

// ─── verifyHasCompany : 8 cas comportementaux ──────────────────────────

describe("verifyHasCompany() — contrat strict fail-CLOSED", () => {
  beforeEach(() => {
    clearHasCompanyCache();
    (firebaseAuthGateway.getIdToken as ReturnType<typeof vi.fn>).mockResolvedValue(
      "fake-token"
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    clearHasCompanyCache();
  });

  it("granted quand l'API renvoie hasCompany: true", async () => {
    mockFetchOnce({ ok: true, json: { hasCompany: true, count: 1 } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("granted");
  });

  it("DENIED quand hasCompany: false (cas user sans Company)", async () => {
    mockFetchOnce({ ok: true, json: { hasCompany: false, count: 0 } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand hasCompany absent du JSON (réponse mal formée)", async () => {
    mockFetchOnce({ ok: true, json: { count: 0 } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand hasCompany est une chaîne 'true' (pas un booléen strict)", async () => {
    mockFetchOnce({ ok: true, json: { hasCompany: "true" } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand res.ok === false (HTTP 401/500/...)", async () => {
    mockFetchOnce({ ok: false, status: 401, json: { error: "unauth" } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand fetch throw (panne réseau) — fail-closed", async () => {
    mockFetchOnce({ fetchThrows: true });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand le body n'est pas du JSON valide", async () => {
    mockFetchOnce({ ok: true, jsonThrows: true });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand getIdToken renvoie null (auth pas prête)", async () => {
    (firebaseAuthGateway.getIdToken as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      null
    );
    mockFetchOnce({ ok: true, json: { hasCompany: true } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });

  it("DENIED quand getIdToken throw — fail-closed", async () => {
    (firebaseAuthGateway.getIdToken as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("auth blip")
    );
    mockFetchOnce({ ok: true, json: { hasCompany: true } });
    const verdict = await verifyHasCompany("user-1");
    expect(verdict).toBe("denied");
  });
});

// ─── Cache only-positive ────────────────────────────────────────────────

describe("Cache hasCompany — only-positive", () => {
  beforeEach(() => clearHasCompanyCache());
  afterEach(() => {
    vi.unstubAllGlobals();
    clearHasCompanyCache();
  });

  it("met en cache un granted (true) et le ressort sans refetch", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ hasCompany: true }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchSpy);

    expect(await verifyHasCompany("user-A")).toBe("granted");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 2e appel : cache hit, pas de nouvel appel réseau.
    expect(await verifyHasCompany("user-A")).toBe("granted");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("NE met PAS en cache un denied (hasCompany false) — refetch à chaque appel", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ hasCompany: false }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchSpy);

    expect(await verifyHasCompany("user-B")).toBe("denied");
    expect(await verifyHasCompany("user-B")).toBe("denied");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("clearHasCompanyCache(uid) invalide le cache pour cet uid", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ hasCompany: true }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchSpy);

    await verifyHasCompany("user-C");
    clearHasCompanyCache("user-C");
    await verifyHasCompany("user-C");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

// ─── Tests structurels : pages gardées vs exclues ─────────────────────

const GUARDED_PAGES = [
  "app/synthese/page.tsx",
  "app/analysis/page.tsx",
  "app/analysis/[id]/page.tsx",
  "app/documents/page.tsx",
  "app/etats-financiers/bilan/page.tsx",
  "app/etats-financiers/compte-de-resultat/page.tsx",
  "app/assistant-ia/page.tsx",
  "app/assistant-ia/chat/page.tsx",
  "app/assistant-ia/chat/[conversationId]/page.tsx",
];

const UNGUARDED_PAGES = [
  "app/onboarding/entreprise/page.tsx",
  "app/upload/page.tsx",
  "app/upload/manual/page.tsx",
  "app/account/page.tsx",
  "app/settings/page.tsx",
];

describe("Présence de RequireCompanyGate dans les pages company_owner", () => {
  for (const rel of GUARDED_PAGES) {
    it(`${rel} contient <RequireCompanyGate>`, () => {
      const content = readPage(rel);
      expect(content).toContain("RequireCompanyGate");
      expect(content).toContain("<RequireCompanyGate>");
      const idxAuth = content.indexOf("<AuthGate");
      const idxGate = content.indexOf("<RequireCompanyGate");
      expect(idxAuth).toBeGreaterThan(-1);
      expect(idxGate).toBeGreaterThan(idxAuth);
    });
  }
});

describe("ABSENCE de RequireCompanyGate sur les pages à exclure (anti-boucle)", () => {
  for (const rel of UNGUARDED_PAGES) {
    it(`${rel} N'a PAS <RequireCompanyGate>`, () => {
      const content = readPage(rel);
      expect(content).not.toMatch(/<RequireCompanyGate[\s>]/);
      expect(content).not.toMatch(/^import\s.*RequireCompanyGate/m);
    });
  }
});

// ─── Anti-régression : le code source NE DOIT PLUS contenir de fail-open ─

describe("RequireCompanyGate.tsx — pas de fail-open (anti-régression)", () => {
  const src = readFileSync(
    path.join(ROOT, "components/auth/RequireCompanyGate.tsx"),
    "utf8"
  );

  it("n'utilise plus le pattern legacy `setStatus(\"ok\")`", () => {
    // L'ancien status "ok" a été remplacé par "granted". Toute
    // réapparition serait un retour au fail-open.
    expect(src).not.toMatch(/setStatus\(\s*["']ok["']\s*\)/);
  });

  it("rend `children` UNIQUEMENT quand status === \"granted\"", () => {
    // La condition de rendu doit être strictement "granted",
    // pas une négation type `status !== "checking"`.
    expect(src).toMatch(/status\s*!==\s*["']granted["']/);
  });

  it("strict check booléen sur hasCompany (=== true)", () => {
    expect(src).toMatch(/hasCompany\?\s*:\s*unknown[\s\S]{0,80}===\s*true/);
  });

  it("désactive le cache HTTP (cache: \"no-store\")", () => {
    expect(src).toMatch(/cache:\s*["']no-store["']/);
  });
});
