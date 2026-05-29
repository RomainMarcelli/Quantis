// File: hooks/useSourceScopedYear.ts
// Role: gère l'exercice (année) sélectionné en le scoping À LA SOURCE active et
// en le mémorisant durablement (localStorage). Utilisé par /synthese et
// /analysis pour que l'année :
//   - soit CONSERVÉE d'une page à l'autre (pour une même source) ;
//   - soit RESTAURÉE au retour sur une source (Documents 2025 → Pennylane →
//     retour Documents = 2025, pas la plus récente) ;
//   - ne se mélange JAMAIS entre sources (Documents vs Pennylane ont des années
//     distinctes) ;
//   - se recale sur la plus récente UNIQUEMENT si l'année mémorisée n'existe
//     plus dans la source active.
//
// Architecture : UN SEUL effet déterministe (pas de race entre "restauration"
// et "recalage" — l'ancien bug). Toute la décision est dans la fonction pure
// `resolveYearForSource` (testée unitairement).
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountingSource } from "@/types/dataSources";
import {
  resolveYearForSource,
  type SyntheseYearOption,
} from "@/lib/synthese/synthesePeriod";
import { readStoredYear, writeStoredYear } from "@/lib/synthese/selectedYearStore";

export function useSourceScopedYear(
  source: AccountingSource | null,
  yearOptions: SyntheseYearOption[]
): readonly [string, (value: string) => void] {
  const [year, setYear] = useState("");
  const lastSourceRef = useRef<AccountingSource | null | undefined>(undefined);

  // Effet UNIQUE : restauration + recalage en une seule décision déterministe.
  //   - au CHANGEMENT de source : on lit l'année mémorisée de la NOUVELLE source
  //     et on l'utilise comme priorité (currentSelected = "" car `year` provient
  //     encore de l'ANCIENNE source). La valeur mémorisée valide prime → plus de
  //     recalage qui écrase la restauration (le bug corrigé).
  //   - dans la MÊME source : la sélection courante (`year`) prime, recalée sur
  //     la plus récente seulement si elle n'est plus dans les options.
  useEffect(() => {
    const sourceChanged = lastSourceRef.current !== source;
    lastSourceRef.current = source;

    if (!source) {
      if (year !== "") setYear("");
      return;
    }

    const memorized = sourceChanged ? readStoredYear(source) : null;
    const currentSelected = sourceChanged ? "" : year;
    const next = resolveYearForSource(memorized, yearOptions, currentSelected);
    if (next !== year) setYear(next);
  }, [source, yearOptions, year]);

  // Persistance durable, par source — capture aussi bien les valeurs
  // restaurées/recalées que les sélections manuelles.
  useEffect(() => {
    if (source && year) writeStoredYear(source, year);
  }, [source, year]);

  // Sélection manuelle : met à jour le state ET écrit IMMÉDIATEMENT dans le
  // store (ne dépend pas du flush de l'effet de persistance — robuste si
  // l'utilisateur change de source juste après).
  const select = useCallback(
    (value: string) => {
      setYear(value);
      if (source) writeStoredYear(source, value);
    },
    [source]
  );

  return [year, select] as const;
}
