// app/activate/page.tsx
// Page d'activation entreprise (company_owner) depuis le lien email tokenisé :
//   /activate?token=<uuid>
// Le visiteur (invité) crée son mot de passe et active son accès à la Company
// rattachée. Type figé via le token (O3). Cf. components/auth/ActivateView.
import { ActivateView } from "@/components/auth/ActivateView";
import { ROUTES } from "@/lib/config/routes";
import { redirect } from "next/navigation";

type ActivatePageProps = {
  searchParams?: Promise<{ token?: string | string[] }>;
};

export default async function ActivatePage({ searchParams }: ActivatePageProps) {
  const params = (await searchParams) ?? {};
  const raw = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";
  const token = raw.trim();
  // Sans token exploitable, rien à activer → page d'accès.
  if (!token) redirect(ROUTES.HOME);

  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-12 md:py-16">
      <ActivateView token={token} />
    </main>
  );
}
