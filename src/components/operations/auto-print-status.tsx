"use client";

import { AlertTriangle, CheckCircle2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { printBridge } from "@/modules/operations/print-bridge";
import type { AutoPrintState } from "@/modules/printing/use-auto-print";

type AutoPrintStatusProps = {
  state: AutoPrintState;
  onPair: () => void;
  onDismiss: () => void;
};

/** Faixa da tela de Pedidos com a situação da impressão automática. Some quando a opção está desligada. */
export function AutoPrintStatus({ state, onPair, onDismiss }: AutoPrintStatusProps) {
  if (state.kind === "off") return null;

  if (state.kind === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
        <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
        <p className="min-w-0 flex-1 font-medium">
          A comanda do pedido #{state.order.order_number} não saiu sozinha: {state.message}
        </p>
        <Button size="sm" variant="secondary" onClick={() => void printBridge.print(state.order)}>
          <Printer aria-hidden="true" className="size-4" />
          Imprimir agora
        </Button>
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dispensar
        </Button>
      </div>
    );
  }

  if (state.kind === "unsupported") {
    return (
      <p role="status" className="flex items-center gap-2 rounded-control bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
        <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
        Impressão automática ligada, mas este navegador não imprime direto pela USB. Use o Chrome ou o Edge no computador da impressora.
      </p>
    );
  }

  if (state.kind === "needs-pairing") {
    return (
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-control bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
        <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
        <p className="min-w-0 flex-1">Impressão automática ligada, mas a impressora USB ainda não foi pareada neste computador.</p>
        <Button size="sm" variant="secondary" onClick={onPair}>
          Parear impressora
        </Button>
      </div>
    );
  }

  const text =
    state.kind === "printing"
      ? `Imprimindo a comanda do pedido #${state.orderNumber}...`
      : state.kind === "printed"
        ? `Comanda do pedido #${state.orderNumber} enviada para a impressora.`
        : "Impressão automática ligada: os pedidos do site saem sozinhos na impressora.";
  return (
    <p role="status" className="flex items-center gap-2 rounded-control bg-accent-soft px-3 py-2 text-sm text-accent-soft-fg">
      <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
      {text}
    </p>
  );
}
