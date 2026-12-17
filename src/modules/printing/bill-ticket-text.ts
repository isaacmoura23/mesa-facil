import { paymentMethodLabel } from "@/modules/tab-billing/types";
import { formatMoney } from "@/modules/operations/format";
import { BILL_DOCUMENT_LABELS, BILL_NOT_FISCAL_NOTICE, billPlace, billTotals, type BillPayload } from "./bill";
import { EscPosBuilder } from "./escpos";
import type { PaperWidth } from "./types";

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

function twoColumn(left: string, right: string, cols: number): string {
  const space = Math.max(1, cols - right.length);
  const label = left.length > space ? left.slice(0, Math.max(0, space - 1)) : left;
  return label.padEnd(space) + right;
}

/** Monta a conta (parcial ou final) de uma comanda em ESC/POS pronto para a saída USB. */
export function buildBillTicketBytes(payload: BillPayload, width: PaperWidth, copyNumber = 1): Uint8Array {
  const cols = COLUMNS[width];
  const rule = "-".repeat(cols);
  const { items, subtotalCents, paidCents, remainingCents } = billTotals(payload);
  const label = BILL_DOCUMENT_LABELS[payload.document_type];
  const place = billPlace(payload);
  const tab = payload.tab;
  const settled = remainingCents === 0;

  const doc = new EscPosBuilder().init();

  doc.align("center").bold(true).doubleHeight(true).line(payload.restaurant_name).doubleHeight(false);
  doc.line(label);
  if (copyNumber > 1) doc.line(`${copyNumber}a VIA (REIMPRESSAO)`);
  for (const line of wrap(BILL_NOT_FISCAL_NOTICE[payload.document_type], cols)) doc.line(line);
  doc.bold(false).align("left").line(rule);

  if (place) doc.line(twoColumn("Local", place, cols));
  if (tab?.guests) doc.line(twoColumn("Pessoas", String(tab.guests), cols));
  if (tab?.opened_at_local) doc.line(twoColumn("Abertura", tab.opened_at_local, cols));
  if (tab?.closed_at_local) doc.line(twoColumn("Fechamento", tab.closed_at_local, cols));
  if (payload.printed_at_local) doc.line(twoColumn("Emissao", payload.printed_at_local, cols));

  doc.line(rule);

  if (items.length === 0) {
    doc.line("Nenhum item consumido.");
  } else {
    for (const item of items) {
      const price = item.line_total_cents != null ? formatMoney(item.line_total_cents) : "";
      const nameCols = price ? cols - price.length - 1 : cols;
      const nameLines = wrap(`${item.quantity}x ${item.name}`, nameCols);
      nameLines.forEach((line, index) => doc.line(index === 0 && price ? twoColumn(line, price, cols) : line));
      if (item.variant_name) for (const line of wrap(item.variant_name, cols - 2)) doc.line(`  ${line}`);
      for (const modifier of item.modifiers) {
        const qtyPrefix = modifier.quantity > 1 ? `${modifier.quantity}x ` : "";
        const priceSuffix = modifier.price_delta_cents > 0 ? ` (${formatMoney(modifier.price_delta_cents)})` : "";
        for (const line of wrap(`+ ${qtyPrefix}${modifier.name}${priceSuffix}`, cols - 2)) doc.line(`  ${line}`);
      }
      if (item.notes) for (const line of wrap(`OBS: ${item.notes}`, cols - 2)) doc.line(`  ${line}`);
    }
  }

  doc.line(rule);
  doc.bold(true).line(twoColumn("CONSUMO", formatMoney(subtotalCents), cols)).bold(false);

  if (payload.payments.length > 0) {
    doc.line(rule);
    doc.bold(true).line("Pagamentos registrados").bold(false);
    for (const payment of payload.payments) {
      doc.line(twoColumn(paymentMethodLabel(payment.method), formatMoney(payment.amount_cents), cols));
    }
    doc.bold(true).line(twoColumn("Total pago", formatMoney(paidCents), cols)).bold(false);
  }

  doc.line(rule);
  doc.bold(true).line(twoColumn(settled ? "SALDO" : "A PAGAR", formatMoney(remainingCents), cols)).bold(false);
  if (settled && subtotalCents > 0) doc.align("center").line("Conta quitada.").align("left");
  if (payload.unpaid_cents) {
    for (const line of wrap(`Comanda fechada com ${formatMoney(payload.unpaid_cents)} em aberto.`, cols)) doc.line(line);
  }

  doc.line(rule);
  doc.align("center");
  for (const line of wrap(BILL_NOT_FISCAL_NOTICE[payload.document_type], cols)) doc.line(line);
  doc.line("Este sistema nao emite nota fiscal.");

  doc.feed(3).cut();
  return doc.build();
}
