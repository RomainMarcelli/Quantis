// Test anti-énumération de POST /api/auth/send-reset :
//   - email inexistant → 200 générique, AUCUN token créé, AUCUN email envoyé
//   - email existant   → 200, token créé + email envoyé
//   - email invalide   → 400
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.hoisted : les factories vi.mock sont hoistées au top — on y déclare les
// mocks pour éviter "Cannot access before initialization".
const { getUserByEmail, createAuthActionToken, sendResetEmail } = vi.hoisted(() => ({
  getUserByEmail: vi.fn(),
  createAuthActionToken: vi.fn(async () => "tok-123"),
  sendResetEmail: vi.fn(async () => {}),
}));

vi.mock("@/lib/server/firebaseAdmin", () => ({
  getFirebaseAdminAuth: () => ({ getUserByEmail }),
}));
vi.mock("@/lib/server/authActionTokens", () => ({ createAuthActionToken }));
vi.mock("@/lib/server/customAuthEmailService", () => ({ sendResetEmail }));
vi.mock("@/lib/server/rateLimit", () => ({ enforceRouteRateLimit: () => null }));

import { POST } from "@/app/api/auth/send-reset/route";

function req(email: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/auth/send-reset", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
    body: JSON.stringify({ email }),
  });
}

describe("POST /api/auth/send-reset — anti-énumération", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("email inexistant → 200 générique, aucun token, aucun email (pas de fuite)", async () => {
    getUserByEmail.mockRejectedValueOnce({ code: "auth/user-not-found" });
    const res = await POST(req("ghost@acme.fr"));
    expect(res.status).toBe(200);
    expect(createAuthActionToken).not.toHaveBeenCalled();
    expect(sendResetEmail).not.toHaveBeenCalled();
  });

  it("email existant → 200 + token créé + email envoyé", async () => {
    getUserByEmail.mockResolvedValueOnce({ uid: "u1", displayName: "Jean Dupont" });
    const res = await POST(req("jean@acme.fr"));
    expect(res.status).toBe(200);
    expect(createAuthActionToken).toHaveBeenCalledWith(
      expect.objectContaining({ type: "reset_password", userId: "u1", email: "jean@acme.fr" })
    );
    expect(sendResetEmail).toHaveBeenCalledTimes(1);
  });

  it("réponse identique (200) que le compte existe ou non", async () => {
    getUserByEmail.mockRejectedValueOnce({ code: "auth/user-not-found" });
    const a = await POST(req("ghost@acme.fr"));
    getUserByEmail.mockResolvedValueOnce({ uid: "u1" });
    const b = await POST(req("real@acme.fr"));
    expect(a.status).toBe(b.status);
    expect(a.status).toBe(200);
  });

  it("email invalide → 400", async () => {
    const res = await POST(req("pas-un-email"));
    expect(res.status).toBe(400);
    expect(createAuthActionToken).not.toHaveBeenCalled();
  });
});
