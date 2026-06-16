// GET /api/debug/env-check
// Endpoint de debug pour vérifier que les variables d'env Pennylane Firm
// sont bien injectées côté runtime serveur. Activé seulement si
// ENABLE_ENV_DEBUG === "true". À désactiver en prod après diagnostic.

import { NextResponse } from "next/server";
import { blockDebugRouteInProduction } from "@/lib/server/debugRouteGuard";

export const runtime = "nodejs";

export async function GET() {
  const blocked = blockDebugRouteInProduction();
  if (blocked) return blocked;

  const DEBUG_ENABLED = process.env.ENABLE_ENV_DEBUG === "true";

  if (!DEBUG_ENABLED) {
    return NextResponse.json(
      { error: "Debug endpoint disabled" },
      { status: 403 }
    );
  }

  const checks = {
    PENNYLANE_OAUTH_CLIENT_ID: {
      present: !!process.env.PENNYLANE_OAUTH_CLIENT_ID,
      length: process.env.PENNYLANE_OAUTH_CLIENT_ID?.length || 0,
    },
    PENNYLANE_OAUTH_CLIENT_SECRET: {
      present: !!process.env.PENNYLANE_OAUTH_CLIENT_SECRET,
      length: process.env.PENNYLANE_OAUTH_CLIENT_SECRET?.length || 0,
    },
    PENNYLANE_REDIRECT_URI: {
      present: !!process.env.PENNYLANE_REDIRECT_URI,
      value: process.env.PENNYLANE_REDIRECT_URI || "N/A",
    },
    APP_BASE_URL: {
      present: !!process.env.APP_BASE_URL,
      value: process.env.APP_BASE_URL || "N/A",
    },
  };

  return NextResponse.json({
    checks,
    allPresent: Object.values(checks).every((c) => c.present),
  });
}
