import type { OperationsOrder } from "@/modules/operations/types";

/** Só pedido novo do cardápio digital, com a opção ligada e permissão de imprimir, imprime sozinho. */
export function shouldAutoPrint(args: {
  enabled: boolean;
  canPrint: boolean;
  order: Pick<OperationsOrder, "source" | "status">;
}): boolean {
  return args.enabled && args.canPrint && args.order.source === "PUBLIC_WEB" && args.order.status === "RECEIVED";
}

/** Quem recebe pagamento (payments.record) imprime a comanda completa; os demais, a de preparo. */
export function autoPrintDocument(canRecordPayments: boolean): "ORDER_FULL" | "KITCHEN_TICKET" {
  return canRecordPayments ? "ORDER_FULL" : "KITCHEN_TICKET";
}
