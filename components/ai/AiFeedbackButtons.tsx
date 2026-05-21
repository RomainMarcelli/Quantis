// File: components/ai/AiFeedbackButtons.tsx
// Role: boutons 👍/👎 affichés sous une réponse assistant.
//
// Pattern : hook-free + DOM mutation (cohérent avec MessageActionsBlock dans
// `AiResponseCard.tsx`). Pourquoi : le test walker du projet appelle les
// composants comme des fonctions pour traverser leur output, ce qui interdit
// l'usage de `useState` (les hooks exigent un render context React). On
// reproduit donc la même technique que pour le bouton "Copier" : on rend
// les éléments dans leur état initial puis on mute le DOM dans les handlers.
//
// Comportement :
//   - Clic 👍 : appelle onSubmit("positive"). Si déjà actif → onSubmit(null).
//   - Clic 👎 : ouvre la modale (DOM mutation : style.display = flex).
//     Submit modale → onSubmit("negative", reason). Cancel → ferme sans
//     appeler onSubmit. Si déjà actif → onSubmit(null) sans ouvrir la modale.
//
// La synchronisation de l'état affiché se fait au prochain render (le parent
// met à jour `initialFeedback`). On ne stocke pas d'état local React.
"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";

export type FeedbackRating = "positive" | "negative";

export const FEEDBACK_REASON_MAX_CHARS = 500;

/**
 * Calcule la prochaine valeur du feedback selon l'état courant et le clic.
 * Helper pur exporté pour tests unitaires (sans avoir à mocker React).
 *
 * Retour :
 *   - `null` si annulation (clic sur le bouton déjà actif)
 *   - "positive" si activation 👍
 *   - "negative" si activation 👎 (la raison est gérée séparément via modale)
 */
export function computeNextFeedback(
  current: FeedbackRating | null,
  clicked: FeedbackRating
): FeedbackRating | null {
  if (current === clicked) return null;
  return clicked;
}

type AiFeedbackButtonsProps = {
  /** Index du message ciblé (utilisé comme messageId vers l'API). */
  messageId: string;
  conversationId: string;
  initialFeedback?: { rating: FeedbackRating; reason?: string } | null;
  /**
   * Soumission du feedback. `null` = annulation. Le composant ne gère pas
   * la persistance ; il délègue au parent qui call l'API.
   */
  onSubmit: (rating: FeedbackRating | null, reason?: string) => void;
  /** Désactive les boutons (ex. pendant le streaming). */
  disabled?: boolean;
};

export function AiFeedbackButtons({
  messageId,
  conversationId,
  initialFeedback,
  onSubmit,
  disabled,
}: AiFeedbackButtonsProps) {
  const currentRating: FeedbackRating | null = initialFeedback?.rating ?? null;

  function findModal(target: EventTarget | null): HTMLElement | null {
    // Garde-fou pour les environnements sans DOM (tests Node sans jsdom) :
    // on vérifie l'existence du global HTMLElement plutôt que d'utiliser
    // `instanceof` qui lance une ReferenceError.
    if (
      typeof HTMLElement === "undefined" ||
      !target ||
      !(target instanceof HTMLElement)
    ) {
      return null;
    }
    // Remonte au conteneur racine du composant (le fragment racine partage un
    // wrapper data-feedback-root). Sur ce wrapper, on retrouve la modale par
    // son data-attribute.
    const root = target.closest("[data-feedback-root]") as HTMLElement | null;
    if (!root) return null;
    return root.querySelector<HTMLElement>(
      `[data-ai-feedback-modal="${messageId}"]`
    );
  }

  function handleThumbsUp(e: React.MouseEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (currentRating === "positive") {
      onSubmit(null);
      return;
    }
    // Si on transitionne depuis "negative" vers "positive", on demande au
    // parent d'effacer la raison existante (override clean).
    onSubmit("positive");
    void e;
  }

  function handleThumbsDown(e: React.MouseEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (currentRating === "negative") {
      onSubmit(null);
      return;
    }
    // Ouvre la modale via DOM mutation (pas de useState ici, cf. en-tête).
    const modal = findModal(e.currentTarget);
    if (modal) {
      modal.style.display = "flex";
      // Reset du textarea à chaque ouverture.
      const ta = modal.querySelector<HTMLTextAreaElement>("textarea");
      if (ta) ta.value = "";
      const counter = modal.querySelector<HTMLElement>("[data-counter]");
      if (counter) counter.textContent = `0 / ${FEEDBACK_REASON_MAX_CHARS}`;
      // Focus le textarea pour faciliter la saisie.
      setTimeout(() => ta?.focus(), 0);
    }
  }

  function handleModalSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const modal = (e.currentTarget.closest(
      "[data-ai-feedback-modal]"
    ) as HTMLElement | null) ?? findModal(e.currentTarget as unknown as EventTarget);
    const ta = modal?.querySelector<HTMLTextAreaElement>("textarea");
    const raw = ta?.value ?? "";
    const reason = raw.trim().slice(0, FEEDBACK_REASON_MAX_CHARS);
    if (modal) modal.style.display = "none";
    onSubmit("negative", reason || undefined);
  }

  function handleModalCancel(e: React.MouseEvent<HTMLButtonElement>) {
    const modal = (e.currentTarget.closest(
      "[data-ai-feedback-modal]"
    ) as HTMLElement | null) ?? findModal(e.currentTarget);
    if (modal) modal.style.display = "none";
  }

  function handleTextareaInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    // Tronque à FEEDBACK_REASON_MAX_CHARS et met à jour le compteur.
    const v = e.currentTarget.value.slice(0, FEEDBACK_REASON_MAX_CHARS);
    if (v !== e.currentTarget.value) {
      e.currentTarget.value = v;
    }
    const modal = e.currentTarget.closest("[data-ai-feedback-modal]");
    const counter = modal?.querySelector<HTMLElement>("[data-counter]");
    if (counter) counter.textContent = `${v.length} / ${FEEDBACK_REASON_MAX_CHARS}`;
  }

  const upActive = currentRating === "positive";
  const downActive = currentRating === "negative";

  return (
    <span data-feedback-root data-message-id={messageId}>
      <button
        type="button"
        onClick={handleThumbsUp}
        disabled={disabled}
        aria-label={upActive ? "Annuler le retour positif" : "Réponse utile"}
        aria-pressed={upActive}
        data-ai-action="thumbs-up"
        data-ai-feedback-state={upActive ? "active" : "inactive"}
        data-message-id={messageId}
        data-conversation-id={conversationId}
        className="inline-flex items-center justify-center rounded-md p-1 transition disabled:opacity-40"
        style={{
          color: upActive ? "var(--app-success)" : "var(--app-text-tertiary)",
          backgroundColor: "transparent",
        }}
        onMouseEnter={(e) => {
          if (disabled) return;
          e.currentTarget.style.backgroundColor = "var(--app-surface-soft)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = "transparent";
        }}
      >
        <ThumbsUp
          className="h-3.5 w-3.5"
          fill={upActive ? "currentColor" : "none"}
          strokeWidth={1.75}
        />
      </button>
      <button
        type="button"
        onClick={handleThumbsDown}
        disabled={disabled}
        aria-label={
          downActive ? "Annuler le retour négatif" : "Réponse insatisfaisante"
        }
        aria-pressed={downActive}
        data-ai-action="thumbs-down"
        data-ai-feedback-state={downActive ? "active" : "inactive"}
        data-message-id={messageId}
        data-conversation-id={conversationId}
        className="inline-flex items-center justify-center rounded-md p-1 transition disabled:opacity-40"
        style={{
          color: downActive ? "var(--app-danger)" : "var(--app-text-tertiary)",
          backgroundColor: "transparent",
        }}
      >
        <ThumbsDown
          className="h-3.5 w-3.5"
          fill={downActive ? "currentColor" : "none"}
          strokeWidth={1.75}
        />
      </button>

      {/* Modale — toujours rendue, hidden par défaut, affichée via DOM mutation
          au clic 👎. Cohérent avec le pattern "Copié!" de MessageActionsBlock. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Préciser le retour négatif"
        data-ai-feedback-modal={messageId}
        className="fixed inset-0 z-40 items-center justify-center p-4"
        style={{
          display: "none",
          backgroundColor: "rgba(0,0,0,0.55)",
        }}
      >
        <form
          onSubmit={handleModalSubmit}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-xl p-5 shadow-2xl"
          style={{
            backgroundColor: "var(--app-card-bg)",
            border: "1px solid rgba(255,255,255,0.10)",
          }}
        >
          <h3
            className="text-[15px] font-semibold"
            style={{ color: "var(--app-text-primary)" }}
          >
            Qu&apos;est-ce qui n&apos;a pas fonctionné ?
          </h3>
          <p
            className="mt-1 text-[12px]"
            style={{ color: "var(--app-text-tertiary)" }}
          >
            Optionnel — ces informations nous aident à améliorer l&apos;assistant.
          </p>
          <textarea
            onChange={handleTextareaInput}
            maxLength={FEEDBACK_REASON_MAX_CHARS}
            rows={4}
            aria-label="Raison du retour négatif"
            placeholder="Ex : la réponse n'utilise pas mes vrais chiffres…"
            className="mt-3 block w-full resize-none text-[13px] leading-relaxed outline-none"
            style={{
              borderRadius: 10,
              border: "1px solid var(--app-border-strong)",
              padding: "10px 12px",
              backgroundColor: "var(--app-surface-soft)",
              color: "var(--app-text-primary)",
            }}
          />
          <p
            className="mt-1 text-right text-[11px]"
            data-counter
            style={{ color: "var(--app-text-tertiary)" }}
          >
            0 / {FEEDBACK_REASON_MAX_CHARS}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleModalCancel}
              data-ai-feedback-cancel
              aria-label="Annuler le retour négatif"
              className="rounded-md px-3 py-1.5 text-[13px] transition"
              style={{
                border: "1px solid var(--app-border-strong)",
                color: "var(--app-text-secondary)",
                backgroundColor: "transparent",
              }}
            >
              Annuler
            </button>
            <button
              type="submit"
              data-ai-feedback-submit
              aria-label="Envoyer le retour négatif"
              className="rounded-md px-3 py-1.5 text-[13px] font-medium transition"
              style={{
                backgroundColor: "var(--app-brand-gold-deep)",
                color: "#fff",
              }}
            >
              Envoyer
            </button>
          </div>
        </form>
      </div>
    </span>
  );
}
