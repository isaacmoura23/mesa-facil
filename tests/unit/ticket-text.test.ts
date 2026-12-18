import { describe, expect, it } from "vitest";
import { EscPosBuilder } from "@/modules/printing/escpos";
import { buildTicketBytes } from "@/modules/printing/ticket-text";
import type { PrintPayload } from "@/modules/printing/types";

const basePayload: PrintPayload = {
  document_type: "KITCHEN_TICKET",
  restaurant_name: "Pastelaria e Pizzaria O Nailton",
  order_number: 1,
  fulfillment_type: "DINE_IN",
  created_at: null,
  created_at_local: "16/12 22:49",
  table_label: "2",
  tab_label: null,
  notes: null,
  items: [
    {
      name: "Pastel de Presunto",
      variant_name: "Pequeno",
      quantity: 1,
      unit_price_cents: null,
      modifiers_cents: null,
      line_total_cents: null,
      notes: null,
      modifiers: [],
    },
  ],
  customer_first_name: null,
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
  confirmed_at_local: null,
  payments: [],
};

describe("EscPosBuilder", () => {
  it("inicia com ESC @ e seleciona a página de código CP850", () => {
    const bytes = new EscPosBuilder().init().build();
    expect(Array.from(bytes)).toEqual([0x1b, 0x40, 0x1b, 0x74, 2]);
  });

  it("converte acentos comuns de pt-BR para CP850 em vez de UTF-8", () => {
    const bytes = new EscPosBuilder().text("ção").build();
    // ç=0x87, ã=0xc6, o
    expect(Array.from(bytes)).toEqual([0x87, 0xc6, 0x6f]);
  });

  it("cai para versão sem acento quando o caractere não está no CP850", () => {
    const bytes = new EscPosBuilder().text("emoji 🍕").build();
    // o emoji não mapeado vira "?"
    expect(bytes.at(-1)).toBe(0x3f);
  });
});

describe("buildTicketBytes", () => {
  it("monta um ticket não vazio terminando em corte de papel (GS V 0)", () => {
    const bytes = buildTicketBytes(basePayload, "58", 1);
    expect(bytes.length).toBeGreaterThan(0);
    expect(Array.from(bytes.slice(-2))).toEqual([0x56, 0x00]);
  });

  it("inclui o nome do restaurante e o número do pedido no texto decodificado", () => {
    const bytes = buildTicketBytes(basePayload, "80", 1);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("O Nailton");
    expect(text).toContain("PEDIDO #1");
    expect(text).toContain("Pastel de Presunto");
  });

  it("marca reimpressão quando copyNumber > 1", () => {
    const bytes = buildTicketBytes(basePayload, "80", 2);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("2a VIA (REIMPRESSAO)");
  });
});

describe("espaços especiais no ESC/POS", () => {
  it("converte espaço sem quebra (R$\u00a027,00 do Intl) em espaço comum, sem '?'", () => {
    const bytes = new EscPosBuilder().text("R$\u00a027,00\u202fx").build();
    expect(Array.from(bytes)).toEqual(Array.from(Buffer.from("R$ 27,00 x", "latin1")));
    expect(Array.from(bytes)).not.toContain(0x3f);
  });
});
