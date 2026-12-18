import { describe, expect, it } from "vitest";
import { autoPrintDocument, shouldAutoPrint } from "@/modules/printing/auto-print";
import { buildTicketBytes } from "@/modules/printing/ticket-text";
import type { PrintPayload } from "@/modules/printing/types";

const web = { source: "PUBLIC_WEB", status: "RECEIVED" } as const;

describe("shouldAutoPrint", () => {
  it("imprime pedido novo do site com a opção ligada e permissão", () => {
    expect(shouldAutoPrint({ enabled: true, canPrint: true, order: web })).toBe(true);
  });
  it.each([
    ["opção desligada", { enabled: false, canPrint: true, order: web }],
    ["sem permissão de imprimir", { enabled: true, canPrint: false, order: web }],
    ["pedido de balcão/mesa", { enabled: true, canPrint: true, order: { source: "STAFF", status: "RECEIVED" } }],
    ["pedido que não está mais novo", { enabled: true, canPrint: true, order: { source: "PUBLIC_WEB", status: "CONFIRMED" } }],
  ] as const)("não imprime: %s", (_label, args) => {
    expect(shouldAutoPrint(args)).toBe(false);
  });
});

describe("autoPrintDocument", () => {
  it("comanda completa para quem recebe pagamento; preparo para os demais", () => {
    expect(autoPrintDocument(true)).toBe("ORDER_FULL");
    expect(autoPrintDocument(false)).toBe("KITCHEN_TICKET");
  });
});

const payload: PrintPayload = {
  document_type: "KITCHEN_TICKET",
  restaurant_name: "Pastelaria e Pizzaria O Nailton",
  order_number: 12,
  fulfillment_type: "PICKUP",
  created_at: null,
  created_at_local: "17/12 22:00",
  table_label: null,
  tab_label: null,
  notes: null,
  items: [],
  customer_first_name: "Ana",
  customer_name: null,
  subtotal_cents: null,
  delivery_fee_cents: null,
  discount_cents: null,
  total_cents: null,
  payment_status: null,
  payment_method: null,
  change_for_cents: null,
  delivery_address: null,
  customer_phone: null,
  public_code: null,
  estimated_ready_at_local: null,
} as unknown as PrintPayload;

describe("destaque PEDIDO DO SITE na comanda", () => {
  const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
  it("aparece só quando o pedido veio do cardápio digital", () => {
    expect(text(buildTicketBytes(payload, "58", 1, { fromSite: true }))).toContain("PEDIDO DO SITE");
    expect(text(buildTicketBytes(payload, "58", 1, { fromSite: true }))).toContain("(CARDAPIO DIGITAL)");
    expect(text(buildTicketBytes(payload, "58"))).not.toContain("PEDIDO DO SITE");
  });
});
