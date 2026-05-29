// app/cabinet/setup/page.tsx
// Fusionné avec la création de compte : le nom du cabinet est désormais saisi
// directement sur la page de signup unique (/register, VyzorSignupPage).
// Toute URL vers /cabinet/setup redirige vers /register.
import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/config/routes";

export default function CabinetSetupPage() {
  redirect(ROUTES.SIGNUP);
}
