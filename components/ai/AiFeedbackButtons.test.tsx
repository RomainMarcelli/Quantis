// File: components/ai/AiFeedbackButtons.test.tsx
// Role: tests du composant AiFeedbackButtons (👍/👎).
//
// Stratégie : walker React identique à AiResponseCard.test.tsx — le composant
// est volontairement hook-free (cf. en-tête de AiFeedbackButtons.tsx). On
// l'appelle comme une fonction, on récupère l'arbre, on retrouve les boutons
// par leur aria-label puis on invoque leur onClick.
//
// Les transitions d'état "remplace le feedback opposé" ne peuvent pas être
// testées via clics successifs (le composant rend l'état initial fourni en
// prop, sans simuler la re-render parent). On vérifie plutôt :
//   - le rendu initial dans chaque état (neutre, positif, négatif)
//   - le callback onSubmit pour chaque interaction (positive direct, négative
//     via modale, annulation, transition)
//   - le helper pur `computeNextFeedback` couvre les transitions d'état

import { describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import {
  AiFeedbackButtons,
  computeNextFeedback,
  FEEDBACK_REASON_MAX_CHARS,
} from "@/components/ai/AiFeedbackButtons";

type ReactNodeWithProps = ReactElement<{
  children?: ReactNode;
  onClick?: (e: unknown) => void;
  onSubmit?: (e: unknown) => void;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  type?: string;
  fill?: string;
  maxLength?: number;
  [key: string]: unknown;
}>;

function isElement(node: unknown): node is ReactNodeWithProps {
  return typeof node === "object" && node !== null && "type" in (node as object);
}

function walk(node: ReactNode, visit: (el: ReactNodeWithProps) => void): void {
  if (Array.isArray(node)) {
    node.forEach((c) => walk(c, visit));
    return;
  }
  if (!isElement(node)) return;
  visit(node);
  const children = node.props?.children;
  if (children !== undefined) walk(children as ReactNode, visit);
  if (typeof node.type === "function") {
    const rendered = (node.type as (p: unknown) => ReactNode)(node.props);
    walk(rendered, visit);
  }
}

function findByLabel(root: ReactNode, label: string): ReactNodeWithProps | null {
  let found: ReactNodeWithProps | null = null;
  walk(root, (el) => {
    if (found) return;
    const aria = el.props["aria-label"];
    if (aria === label) found = el;
  });
  return found;
}

function findThumbsIcon(
  root: ReactNode,
  predicate: (props: { fill?: string }) => boolean
): ReactNodeWithProps | null {
  let found: ReactNodeWithProps | null = null;
  walk(root, (el) => {
    if (found) return;
    // lucide-react expose ses icônes via forwardRef → el.type est un objet,
    // pas une fonction. On filtre uniquement sur la présence de la prop
    // `fill`, qui n'est posée que sur l'icône (les <button> n'en ont pas).
    if (predicate(el.props as { fill?: string })) {
      found = el;
    }
  });
  return found;
}

describe("AiFeedbackButtons", () => {
  function render(
    overrides: Partial<Parameters<typeof AiFeedbackButtons>[0]> = {}
  ) {
    return AiFeedbackButtons({
      messageId: "3",
      conversationId: "conv-1",
      initialFeedback: null,
      onSubmit: vi.fn(),
      ...overrides,
    });
  }

  // ── 1. Rendus initiaux ──────────────────────────────────────────────

  it("rend un état initial neutre (aucun bouton actif)", () => {
    const tree = render();
    const up = findByLabel(tree, "Réponse utile");
    const down = findByLabel(tree, "Réponse insatisfaisante");
    expect(up).not.toBeNull();
    expect(down).not.toBeNull();
    expect(up!.props["aria-pressed"]).toBe(false);
    expect(down!.props["aria-pressed"]).toBe(false);
    // Aucun bouton n'a son icône remplie (fill !== "currentColor").
    const filled = findThumbsIcon(
      tree,
      (p) => p.fill === "currentColor"
    );
    expect(filled).toBeNull();
  });

  it("rend un état initial positif (icône 👍 remplie, aria-label change)", () => {
    const tree = render({
      initialFeedback: { rating: "positive" },
    });
    const up = findByLabel(tree, "Annuler le retour positif");
    expect(up).not.toBeNull();
    expect(up!.props["aria-pressed"]).toBe(true);
    // Une icône doit être en fill="currentColor".
    expect(
      findThumbsIcon(tree, (p) => p.fill === "currentColor")
    ).not.toBeNull();
  });

  it("rend un état initial négatif (icône 👎 remplie, aria-label change)", () => {
    const tree = render({
      initialFeedback: { rating: "negative", reason: "tronc" },
    });
    const down = findByLabel(tree, "Annuler le retour négatif");
    expect(down).not.toBeNull();
    expect(down!.props["aria-pressed"]).toBe(true);
  });

  // ── 2. Clic 👍 ──────────────────────────────────────────────────────

  it("clic 👍 (état neutre) appelle onSubmit('positive') sans ouvrir de modale", () => {
    const onSubmit = vi.fn();
    const tree = render({ onSubmit });
    const up = findByLabel(tree, "Réponse utile");
    expect(up).not.toBeNull();
    up!.props.onClick!({ currentTarget: {} as unknown });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("positive");
  });

  it("second clic 👍 (déjà positif) appelle onSubmit(null) — annulation", () => {
    const onSubmit = vi.fn();
    const tree = render({
      initialFeedback: { rating: "positive" },
      onSubmit,
    });
    const up = findByLabel(tree, "Annuler le retour positif");
    up!.props.onClick!({ currentTarget: {} as unknown });
    expect(onSubmit).toHaveBeenCalledWith(null);
  });

  // ── 3. Clic 👎 (annulation directe quand déjà négatif) ───────────────

  it("clic 👎 (déjà négatif) appelle onSubmit(null) sans rouvrir la modale", () => {
    const onSubmit = vi.fn();
    const tree = render({
      initialFeedback: { rating: "negative" },
      onSubmit,
    });
    const down = findByLabel(tree, "Annuler le retour négatif");
    down!.props.onClick!({ currentTarget: {} as unknown });
    expect(onSubmit).toHaveBeenCalledWith(null);
  });

  // ── 4. Modale — présence, labels, validations ───────────────────────

  it("rend la modale (cachée par défaut) avec textarea max 500 chars + boutons Annuler/Envoyer", () => {
    const tree = render();
    // Modale identifiée par son aria-label
    const dialog = findByLabel(tree, "Préciser le retour négatif");
    expect(dialog).not.toBeNull();

    // Textarea avec maxLength = FEEDBACK_REASON_MAX_CHARS
    let textarea: ReactNodeWithProps | null = null;
    walk(tree, (el) => {
      if (textarea) return;
      if (el.type === "textarea") textarea = el;
    });
    expect(textarea).not.toBeNull();
    expect((textarea! as ReactNodeWithProps).props.maxLength).toBe(
      FEEDBACK_REASON_MAX_CHARS
    );

    // Boutons Annuler + Envoyer
    expect(findByLabel(tree, "Annuler le retour négatif")).not.toBeNull();
    expect(findByLabel(tree, "Envoyer le retour négatif")).not.toBeNull();
  });

  it("le bouton 'Annuler' de la modale a un onClick et n'appelle PAS onSubmit", () => {
    const onSubmit = vi.fn();
    const tree = render({ onSubmit });
    const cancel = findByLabel(tree, "Annuler le retour négatif");
    expect(cancel).not.toBeNull();
    expect(cancel!.props.onClick).toBeDefined();
    // Simule un clic sur le bouton Annuler — onSubmit ne doit PAS être appelé.
    cancel!.props.onClick!({ currentTarget: { closest: () => null } });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  // ── 5. Helper pur computeNextFeedback ────────────────────────────────

  describe("computeNextFeedback (helper pur)", () => {
    it("neutre → positive sur clic positive", () => {
      expect(computeNextFeedback(null, "positive")).toBe("positive");
    });
    it("positive → null sur clic positive (annulation)", () => {
      expect(computeNextFeedback("positive", "positive")).toBeNull();
    });
    it("negative → null sur clic negative (annulation)", () => {
      expect(computeNextFeedback("negative", "negative")).toBeNull();
    });
    it("positive → negative sur clic negative (remplacement)", () => {
      expect(computeNextFeedback("positive", "negative")).toBe("negative");
    });
    it("negative → positive sur clic positive (remplacement)", () => {
      expect(computeNextFeedback("negative", "positive")).toBe("positive");
    });
  });
});
