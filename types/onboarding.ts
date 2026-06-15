import type { SearchSection } from "@/lib/search/globalSearch";

export type ProductTourRoute =
  | "/"
  | "/upload"
  | "/login"
  | "/register"
  | "/synthese"
  | "/analysis"
  | "/documents"
  | "/assistant-ia"
  | "/etats-financiers"
  | "/tresorerie"
  | "/account"
  | "/cabinet/portefeuille"
  | "/cabinet/entreprises/ajouter";

export type ProductTourAudience = "authenticated" | "anonymous";

/**
 * Type de compte ciblé par le flux authentifié. Le self-signup crée toujours
 * un cabinet (`firm_member`) ; un dirigeant (`company_owner`) arrive par
 * invitation. Le guide adapte ses étapes en conséquence.
 */
export type ProductTourAccountKind = "cabinet" | "company";

export type TourTooltipPlacement = "top" | "bottom" | "left" | "right" | "center";

export type ProductTourStep = {
  id: string;
  title: string;
  description: string;
  route: ProductTourRoute;
  targetId: string;
  section?: SearchSection | "investissements";
  preferredPlacement?: TourTooltipPlacement;
  advanceOnTargetClick?: boolean;
};
