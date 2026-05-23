// lib/server/appBaseUrl.ts
// Résout l'URL de base de l'app pour construire des liens absolus dans les
// emails. Jamais de localhost hardcodé : priorité à l'origin de la requête
// (validé), puis aux variables d'env, fallback dev.
export function resolveAppBaseUrl(origin?: string): string {
  const fromOrigin = sanitizeOrigin(origin);
  if (fromOrigin) return fromOrigin;

  const fromEnv =
    sanitizeOrigin(process.env.APP_BASE_URL) ??
    sanitizeOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (fromEnv) return fromEnv;

  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;

  return "http://localhost:3000";
}

function sanitizeOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}
