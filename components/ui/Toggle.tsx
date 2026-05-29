// File: components/ui/Toggle.tsx
// Role: interrupteur on/off réutilisable (switch) de l'app. Fix responsive
// Lot 2 : un seul composant centralisé → un seul endroit à corriger.
//
// Conception robuste qui empêche le rond de « ressortir » du rail :
//   - le rail est un <span> de taille fixe (h-6 w-11) avec items-center →
//     le rond est centré verticalement SANS calcul `top-*` fragile ;
//   - le rond se déplace via `translate-x` (transform GPU, pas `left`),
//     borné pour rester DANS le rail (translate-x-1 → translate-x-5) ;
//   - `flex-shrink-0` : le rail ne se déforme jamais quand le label voisin
//     est long sur mobile (cause du bug « toggle qui ressort ») ;
//   - le bouton englobe une zone tactile de 44px de haut (touch target),
//     tout en gardant un rail visuel compact de 24px.
//
// Couleurs : CSS vars / classes DA (quantis-gold). Aucune couleur en dur.
"use client";

type ToggleProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Libellé accessible (obligatoire pour l'a11y du switch). */
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
};

export function Toggle({ checked, onChange, ariaLabel, id, disabled }: ToggleProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      // Zone tactile confortable (44px de haut) autour du rail visuel.
      className="inline-flex h-11 flex-shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${
          checked
            ? "border-quantis-gold/60 bg-quantis-gold/35"
            : "border-white/20 bg-white/10"
        }`}
      >
        <span
          className={`h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 motion-reduce:transition-none ${
            checked ? "translate-x-5" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
}
