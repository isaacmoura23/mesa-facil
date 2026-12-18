import { describe, expect, it } from "vitest";
import { buildBillTicketBytes } from "@/modules/printing/bill-ticket-text";
import type { BillPayload } from "@/modules/printing/bill";

const basePayload: BillPayload = {
  document_type: "PARTIAL_BILL",
  restaurant_name: "Pastelaria e Pizzaria O Nailton",
  tab: {
    status: "OPEN",
    label: "teste comanda",
    table_name: "2",
    guests: null,
    opened_at_local: "16/12 23:16",
    closed_at_local: null,
  },
  printed_at_local: "16/12 23:22",
  items: [
    {
      name: "Pastel de Presunto",
      variant_name: "Pequeno",
      quantity: 1,
      unit_price_cents: 550,
      modifiers_cents: 0,
      line_total_cents: 550,
      notes: null,
      modifiers: [],
    },
  ],
  orders: [],
  subtotal_cents: 550,
  consumed_cents: 550,
  paid_cents: 550,
  remaining_cents: 0,
  unpaid_cents: null,
  payments: [{ method: "CASH", amount_cents: 550, tendered_cents: 550, change_cents: 0, paid_at_local: "23:17" }],
};

describe("buildBillTicketBytes", () => {
  it("monta uma conta não vazia terminando em corte de papel (GS V 0)", () => {
    const bytes = buildBillTicketBytes(basePayload, "58", 1);
    expect(bytes.length).toBeGreaterThan(0);
    expect(Array.from(bytes.slice(-2))).toEqual([0x56, 0x00]);
  });

  it("inclui local, itens e saldo quitado no texto decodificado", () => {
    const bytes = buildBillTicketBytes(basePayload, "80", 1);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("Mesa 2");
    expect(text).toContain("Pastel de Presunto");
    expect(text).toContain("SALDO");
    expect(text).toContain("Conta quitada.");
  });

  it("mostra A PAGAR quando ainda há saldo em aberto", () => {
    const bytes = buildBillTicketBytes({ ...basePayload, paid_cents: 0, remaining_cents: 550, payments: [] }, "80", 1);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("A PAGAR");
    expect(text).not.toContain("Conta quitada.");
  });

  it("marca reimpressão quando copyNumber > 1", () => {
    const bytes = buildBillTicketBytes(basePayload, "80", 2);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("2a VIA (REIMPRESSAO)");
  });
});
