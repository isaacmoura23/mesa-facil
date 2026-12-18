import { FULFILLMENT_LABELS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "@/modules/operations/types";
import { formatAddress, formatMoney, formatPhone } from "@/modules/operations/format";
import { PAYMENT_METHOD_LABELS as RECORDED_METHOD_LABELS } from "@/modules/tab-billing/types";
import { EscPosBuilder } from "./escpos";
import { DOCUMENT_LABELS, type PaperWidth, type PrintPayload } from "./types";

/** Colunas de texto por largura de papel (fonte normal, modo texto cru). */
const COLUMNS: Record<PaperWidth, number> = { "58": 32, "80": 48 };

function wrap(text: string, cols: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > cols && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Linha com rótulo à esquerda e valor à direita, truncando o rótulo se precisar. */
function twoColumn(left: string, right: string, cols: number): string {
  const space = Math.max(1, cols - right.length);
  const label = left.length > space ? left.slice(0, Math.max(0, space - 1)) : left;
  return label.padEnd(space) + right;
}

/** Monta o documento (comanda de preparo, recibo ou comanda completa) em ESC/POS pronto para a saída USB. */
export type TicketOptions = {
  /** Pedido feito pelo cardápio digital: a comanda ganha o destaque "PEDIDO DO SITE". */
  fromSite?: boolean;
};

export function buildTicketBytes(
  payload: PrintPayload,
  width: PaperWidth,
  copyNumber = 1,
  options: TicketOptions = {},
): Uint8Array {
  const cols = COLUMNS[width];
  const full = payload.document_type === "ORDER_FULL";
  const receipt = payload.document_type === "ORDER_RECEIPT" || full;
  const rule = "-".repeat(cols);

  const doc = new EscPosBuilder().init();

  doc.align("center").bold(true).doubleHeight(true).line(payload.restaurant_name).doubleHeight(false);
  doc.line(DOCUMENT_LABELS[payload.document_type]);
  if (options.fromSite) {
    doc.line("=".repeat(cols));
    doc.doubleHeight(true).line("PEDIDO DO SITE").doubleHeight(false);
    doc.line("(CARDAPIO DIGITAL)");
    doc.line("=".repeat(cols));
  }
  if (copyNumber > 1) doc.line(`${copyNumber}a VIA (REIMPRESSAO)`);
  doc.bold(false).align("left").line(rule);

  doc.bold(true).line(`PEDIDO #${payload.order_number}`).bold(false);

  if (payload.created_at_local) doc.line(twoColumn("Data/hora", payload.created_at_local, cols));
  doc.line(twoColumn("Modalidade", FULFILLMENT_LABELS[payload.fulfillment_type], cols));
  const place = [
    payload.table_label ? `Mesa ${payload.table_label}` : null,
    payload.tab_label ? `Comanda ${payload.tab_label}` : null,
  ]
    .filter(Boolean)
    .join(" / ");
  if (place) doc.line(twoColumn("Local", place, cols));
  const customer = receipt ? payload.customer_name : payload.customer_first_name;
  if (customer) doc.line(twoColumn("Cliente", customer, cols));
  if (full && payload.customer_phone) doc.line(twoColumn("Telefone", formatPhone(payload.customer_phone), cols));
  if (full && payload.public_code) doc.line(twoColumn("Codigo", payload.public_code, cols));
  if (full && payload.estimated_ready_at_local) doc.line(twoColumn("Prazo esperado", payload.estimated_ready_at_local, cols));

  doc.line(rule);

  if (payload.items.length === 0) {
    doc.line("Nenhum item registrado.");
  } else {
    for (const item of payload.items) {
      const qty = `${item.quantity}x `;
      const price = receipt && item.line_total_cents != null ? formatMoney(item.line_total_cents) : "";
      const nameCols = price ? cols - price.length - 1 : cols;
      const nameLines = wrap(`${qty}${item.name}`, nameCols);
      nameLines.forEach((line, index) => {
        doc.line(index === 0 && price ? twoColumn(line, price, cols) : line);
      });
      if (item.variant_name) for (const line of wrap(item.variant_name, cols - 2)) doc.line(`  ${line}`);
      for (const modifier of item.modifiers) {
        const qtyPrefix = modifier.quantity > 1 ? `${modifier.quantity}x ` : "";
        const priceSuffix = receipt && modifier.price_delta_cents > 0 ? ` (${formatMoney(modifier.price_delta_cents)})` : "";
        for (const line of wrap(`+ ${qtyPrefix}${modifier.name}${priceSuffix}`, cols - 2)) doc.line(`  ${line}`);
      }
      if (item.notes) for (const line of wrap(`OBS: ${item.notes}`, cols - 2)) doc.line(`  ${line}`);
    }
  }

  if (payload.notes) {
    doc.line(rule);
    for (const line of wrap(`OBS DO PEDIDO: ${payload.notes}`, cols)) doc.line(line);
  }

  if (receipt) {
    doc.line(rule);
    if (payload.subtotal_cents != null) doc.line(twoColumn("Subtotal", formatMoney(payload.subtotal_cents), cols));
    if (payload.delivery_fee_cents) doc.line(twoColumn("Taxa de entrega", formatMoney(payload.delivery_fee_cents), cols));
    if (payload.discount_cents) doc.line(twoColumn("Desconto", `-${formatMoney(payload.discount_cents)}`, cols));
    if (payload.total_cents != null) {
      doc.bold(true).line(twoColumn("TOTAL", formatMoney(payload.total_cents), cols)).bold(false);
    }

    if (full && payload.payments.length > 0) {
      doc.line(rule);
      doc.bold(true).line("Pagamento recebido").bold(false);
      for (const line of payload.payments) {
        const label = RECORDED_METHOD_LABELS[line.method as keyof typeof RECORDED_METHOD_LABELS] ?? line.method;
        doc.line(twoColumn(label, formatMoney(line.amount_cents), cols));
      }
      for (const line of payload.payments) {
        if (line.tendered_cents != null) doc.line(twoColumn("Valor recebido", formatMoney(line.tendered_cents), cols));
      }
      for (const line of payload.payments) {
        if (line.change_cents != null) doc.bold(true).line(twoColumn("Troco", formatMoney(line.change_cents), cols)).bold(false);
      }
    } else {
      const method = payload.payment_method
        ? (PAYMENT_METHOD_LABELS[payload.payment_method] ?? payload.payment_method)
        : null;
      const payAt =
        payload.fulfillment_type === "DELIVERY" ? "na entrega" : payload.fulfillment_type === "PICKUP" ? "na retirada" : "no local";
      let payLine = method ? `Pagamento declarado: ${method}, a pagar ${payAt}.` : "Forma de pagamento nao declarada.";
      if (payload.payment_method === "CASH" && payload.change_for_cents && payload.total_cents != null) {
        const change = Math.max(0, payload.change_for_cents - payload.total_cents);
        payLine += ` Troco para ${formatMoney(payload.change_for_cents)} (levar ${formatMoney(change)}).`;
      }
      for (const line of wrap(payLine, cols)) doc.line(line);
    }

    if (payload.payment_status) {
      doc.line(`Situacao: ${PAYMENT_STATUS_LABELS[payload.payment_status] ?? payload.payment_status}`);
    }

    const address = formatAddress(payload.delivery_address);
    if (payload.fulfillment_type === "DELIVERY" && address.length > 0) {
      doc.line(rule);
      doc.bold(true).line("Entregar em:").bold(false);
      for (const line of address) for (const wrapped of wrap(line, cols)) doc.line(wrapped);
      if (payload.delivery_address?.complement) for (const line of wrap(`Compl.: ${payload.delivery_address.complement}`, cols)) doc.line(line);
      if (payload.delivery_address?.instructions) for (const line of wrap(`Ref.: ${payload.delivery_address.instructions}`, cols)) doc.line(line);
    }
  }

  doc.line(rule);
  doc.align("center");
  if (full && payload.confirmed_at_local) doc.line(`Pedido aceito em ${payload.confirmed_at_local}`);
  doc.line(receipt ? "Documento sem valor fiscal." : "Comanda de preparo, sem precos.");

  doc.feed(3).cut();
  return doc.build();
}
