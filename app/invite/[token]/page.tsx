// app/invite/[token]/page.tsx
// Landing d'invitation entreprise. InviteAcceptView fournit son propre fond
// (AuthBackground) — pas de wrapper de page (design system unifié).
import { InviteAcceptView } from "@/components/auth/InviteAcceptView";

interface PageProps {
  params: Promise<{ token: string }>;
}

export default async function InvitePage({ params }: PageProps) {
  const { token } = await params;
  return <InviteAcceptView token={token} />;
}
