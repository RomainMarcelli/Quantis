// File: lib/server/debugRouteGuard.ts
// Role: garde de sécurité commun aux routes de DEBUG (app/api/debug/*).
//
// S-H2 (audit 14/06/2026) : les routes /api/debug/* n'étaient gardées par aucun
// middleware en production et restaient accessibles à tout utilisateur
// authentifié — certaines effectuant des écritures / suppressions / syncs non
// bornées (ex. debug/firm-sync : hard delete + re-sync, maxDuration=300).
//
// Choix d'implémentation : un garde appelé EN TÊTE de chaque route plutôt qu'un
// middleware.ts global. Next 16 est en pleine transition « middleware → proxy »
// (cf. `proxyClientMaxBodySize` dans next.config.mjs) ; un garde explicite par
// route est totalement isolé, sans risque d'interférence avec ce proxy ni avec
// les autres routes, et reste centralisé ici (un seul endroit à maintenir).

import { NextResponse } from "next/server";

/**
 * Bloque l'accès aux routes de debug en production. À appeler tout en haut de
 * chaque handler debug :
 *
 *   const blocked = blockDebugRouteInProduction();
 *   if (blocked) return blocked;
 *
 * Retourne une `NextResponse` 404 si `NODE_ENV === "production"`, sinon `null`
 * (la route poursuit normalement en développement / preview).
 */
export function blockDebugRouteInProduction(): NextResponse | null {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Debug routes disabled in production" },
      { status: 404 }
    );
  }
  return null;
}
