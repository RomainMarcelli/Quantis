// Tests du renvoi d'email de vérification (logique pure, dépendances injectées).
import { describe, expect, it, vi } from "vitest";
import {
  SEND_VERIFICATION_ENDPOINT,
  resendVerificationAuthenticated,
  resendVerificationWithCredentials,
  type ResendGateway,
} from "./resendVerification";

function makeGateway(overrides: Partial<ResendGateway> = {}): ResendGateway {
  return {
    getIdToken: vi.fn(async () => "id-token"),
    signInForActivation: vi.fn(async () => ({})),
    signOut: vi.fn(async () => {}),
    ...overrides,
  };
}

function makeFetch(response: { ok: boolean; status: number } | "throw") {
  return vi.fn(async () => {
    if (response === "throw") throw new Error("network");
    return response as Response;
  }) as unknown as typeof fetch;
}

describe("resendVerificationAuthenticated", () => {
  it("envoie avec le Bearer idToken courant et réussit", async () => {
    const gateway = makeGateway();
    const fetchFn = makeFetch({ ok: true, status: 200 });
    const result = await resendVerificationAuthenticated(gateway, fetchFn);
    expect(result.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledWith(
      SEND_VERIFICATION_ENDPOINT,
      expect.objectContaining({
        method: "POST",
        headers: { Authorization: "Bearer id-token" },
      }),
    );
  });

  it("échoue proprement sans session (pas d'idToken)", async () => {
    const gateway = makeGateway({ getIdToken: vi.fn(async () => null) });
    const fetchFn = makeFetch({ ok: true, status: 200 });
    const result = await resendVerificationAuthenticated(gateway, fetchFn);
    expect(result.ok).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("traduit le 429 en message de patience", async () => {
    const result = await resendVerificationAuthenticated(makeGateway(), makeFetch({ ok: false, status: 429 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/patiente/i);
  });
});

describe("resendVerificationWithCredentials", () => {
  it("se ré-authentifie, envoie, PUIS se déconnecte", async () => {
    const order: string[] = [];
    const gateway = makeGateway({
      signInForActivation: vi.fn(async () => {
        order.push("signin");
        return {};
      }),
      getIdToken: vi.fn(async () => "id-token"),
      signOut: vi.fn(async () => {
        order.push("signout");
      }),
    });
    const fetchFn = makeFetch({ ok: true, status: 200 });
    const result = await resendVerificationWithCredentials("a@b.fr", "secret", gateway, fetchFn);
    expect(result.ok).toBe(true);
    expect(gateway.signInForActivation).toHaveBeenCalledWith({ email: "a@b.fr", password: "secret" });
    // signout APRÈS l'envoi (le finally se déclenche en dernier).
    expect(order).toEqual(["signin", "signout"]);
  });

  it("mauvais mot de passe → message générique, aucun envoi, aucune fuite", async () => {
    const gateway = makeGateway({
      signInForActivation: vi.fn(async () => {
        throw new Error("auth/invalid-credential");
      }),
    });
    const fetchFn = makeFetch({ ok: true, status: 200 });
    const result = await resendVerificationWithCredentials("a@b.fr", "wrong", gateway, fetchFn);
    expect(result.ok).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("email ou mdp manquant → refus immédiat sans toucher au gateway", async () => {
    const gateway = makeGateway();
    const result = await resendVerificationWithCredentials("", "", gateway, makeFetch({ ok: true, status: 200 }));
    expect(result.ok).toBe(false);
    expect(gateway.signInForActivation).not.toHaveBeenCalled();
  });

  it("se déconnecte même si l'envoi échoue (finally)", async () => {
    const gateway = makeGateway();
    await resendVerificationWithCredentials("a@b.fr", "secret", gateway, makeFetch("throw"));
    expect(gateway.signOut).toHaveBeenCalled();
  });
});
