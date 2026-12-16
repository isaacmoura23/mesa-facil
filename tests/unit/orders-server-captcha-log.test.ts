/**
 * Fase 3, orders-server: quando o Turnstile recusa o captcha, submitPublicOrder deve registrar
 * o evento (log) ANTES de devolver { status: "captcha" }, sem nunca chegar a create_public_order
 * e sem vazar o captchaToken nem dados do cliente no log.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/env", () => ({ getPublicEnvStatus: () => ({ ok: true }) }));

const verifyCaptcha = vi.fn();
vi.mock("@/lib/captcha/turnstile", () => ({
  verifyCaptcha,
  CAPTCHA_MESSAGES: {
    missing: "Confirme que você não é um robô e tente de novo.",
    invalid: "Não foi possível confirmar a verificação anti-robô. Atualize a verificação e tente de novo.",
    unavailable: "A verificação anti-robô está indisponível agora. Tente novamente em instantes.",
  },
}));

const adminRpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: adminRpc }) }));
vi.mock("@/lib/supabase/server", () => ({ createPublicClient: () => ({ rpc: vi.fn() }) }));

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KEY = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const validInput = (over: Record<string, unknown> = {}) => ({
  fulfillmentType: "PICKUP",
  items: [{ productId: U(1), quantity: 1 }],
  customer: { name: "Maria Souza", phone: "(11) 91234-5678" },
  payment: { method: "PIX" },
  idempotencyKey: KEY,
  captchaToken: "token-secreto-do-cliente",
  ...over,
});

beforeEach(() => {
  vi.resetModules();
  verifyCaptcha.mockReset();
  adminRpc.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("submitPublicOrder: captcha recusado", () => {
  it("registra log com scope 'captcha' (motivo, origem e slug) e NUNCA chama create_public_order", async () => {
    verifyCaptcha.mockResolvedValue({ ok: false, reason: "missing" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { submitPublicOrder } = await import("../../src/modules/orders-server/service");

    const result = await submitPublicOrder(validInput(), { slug: "la-pastelaria", source: "storefront" });

    expect(result).toEqual({
      status: "captcha",
      reason: "missing",
      message: "Confirme que você não é um robô e tente de novo.",
    });
    expect(adminRpc).not.toHaveBeenCalled();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [scopeArg, detailArg] = errorSpy.mock.calls[0];
    expect(scopeArg).toContain("captcha");
    expect(detailArg).toContain("missing");
    expect(detailArg).toContain("storefront");
    expect(detailArg).toContain("la-pastelaria");
    // nunca vaza o token nem dados do cliente no log
    expect(detailArg).not.toContain("token-secreto-do-cliente");
    expect(detailArg).not.toContain("Maria Souza");
  });

  it("com origem 'api' e motivo 'unavailable', o log reflete os dois corretamente", async () => {
    verifyCaptcha.mockResolvedValue({ ok: false, reason: "unavailable" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { submitPublicOrder } = await import("../../src/modules/orders-server/service");

    const result = await submitPublicOrder(validInput(), { slug: "la-pastelaria", source: "api" });

    expect(result.status).toBe("captcha");
    expect(adminRpc).not.toHaveBeenCalled();
    const [, detailArg] = errorSpy.mock.calls[0];
    expect(detailArg).toContain("unavailable");
    expect(detailArg).toContain("api");
  });
});
