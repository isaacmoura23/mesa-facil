"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { AppSupabaseClient } from "@/lib/supabase/types";
import type { OperationsOrder } from "@/modules/operations/types";
import { autoPrintDocument, shouldAutoPrint } from "./auto-print";
import { getPaperWidthSnapshot } from "./paper-width";
import { claimAutoPrint, markPrintJob, requestPrint } from "./rpc";
import { recordDispatch } from "./session-log";
import { buildTicketBytes } from "./ticket-text";
import { hasAuthorizedPrinter, isUsbPrintingSupported, pairPrinter, printRawToUsb } from "./usb-printer";

export type AutoPrintState =
  | { kind: "off" }
  | { kind: "unsupported" }
  | { kind: "needs-pairing" }
  | { kind: "ready" }
  | { kind: "printing"; orderNumber: number }
  | { kind: "printed"; orderNumber: number }
  | { kind: "error"; order: OperationsOrder; message: string };

type Options = { enabled: boolean; canPrint: boolean; canRecordPayments: boolean };

const RETRY_DELAY_MS = 2_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Impressão automática dos pedidos do site: ao chegar um pedido novo (ao vivo), reserva a impressão no
 * banco (só um computador imprime) e manda a comanda direto pela USB. Nunca bloqueia o fluxo: falha vira
 * aviso na tela e o botão Imprimir manual continua funcionando.
 */
export function useAutoPrint({ enabled, canPrint, canRecordPayments }: Options) {
  const supabase = useMemo<AppSupabaseClient>(() => createClient(), []);
  const [paired, setPaired] = useState<boolean | null>(null);
  const [supported, setSupported] = useState(true);
  const [activity, setActivity] = useState<AutoPrintState | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const refreshPairing = useCallback(async () => {
    if (!isUsbPrintingSupported()) {
      setSupported(false);
      setPaired(false);
      return;
    }
    setSupported(true);
    try {
      setPaired(await hasAuthorizedPrinter());
    } catch {
      setPaired(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void (async () => {
      const ok = isUsbPrintingSupported();
      const isPaired = ok ? await hasAuthorizedPrinter().catch(() => false) : false;
      if (!alive) return;
      setSupported(ok);
      setPaired(isPaired);
    })();
    return () => {
      alive = false;
    };
  }, [enabled]);

  const pair = useCallback(async () => {
    try {
      await pairPrinter();
    } catch {
      // o usuário fechou o seletor: só reavalia o estado
    }
    await refreshPairing();
  }, [refreshPairing]);

  const printOrder = useCallback(
    async (order: OperationsOrder) => {
      if (!(await hasAuthorizedPrinter())) {
        setPaired(false);
        setActivity({ kind: "error", order, message: "A impressora USB não está pareada neste computador." });
        return;
      }
      const claimed = await claimAutoPrint(supabase, order.id);
      if (!claimed) return; // outro computador já cuidou desta comanda
      setActivity({ kind: "printing", orderNumber: order.order_number });
      const result = await requestPrint(supabase, order.id, autoPrintDocument(canRecordPayments));
      const bytes = buildTicketBytes(result.payload, getPaperWidthSnapshot(), 1, { fromSite: true });
      let failure: string | null = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          await printRawToUsb(bytes);
          failure = null;
          break;
        } catch (cause) {
          failure = cause instanceof Error ? cause.message : "Falha ao enviar para a impressora.";
          if (attempt === 0) await wait(RETRY_DELAY_MS);
        }
      }
      await markPrintJob(supabase, result.job_id, failure ? "FAILED" : "DISPATCHED").catch(() => {});
      if (failure) {
        setActivity({ kind: "error", order, message: failure });
        return;
      }
      recordDispatch(order.id);
      setActivity({ kind: "printed", orderNumber: order.order_number });
    },
    [supabase, canRecordPayments],
  );

  /** Chamado a cada pedido novo que chega ao vivo. */
  const handleArrival = useCallback(
    (order: OperationsOrder) => {
      if (!shouldAutoPrint({ enabled, canPrint, order })) return;
      queueRef.current = queueRef.current
        .then(() => printOrder(order))
        .catch((cause) => {
          const message = cause instanceof Error ? cause.message : "Não foi possível imprimir a comanda.";
          setActivity({ kind: "error", order, message });
        });
    },
    [enabled, canPrint, printOrder],
  );

  const dismiss = useCallback(() => setActivity(null), []);

  let state: AutoPrintState;
  if (!enabled) state = { kind: "off" };
  else if (activity && activity.kind !== "ready") state = activity;
  else if (!supported) state = { kind: "unsupported" };
  else if (paired === false) state = { kind: "needs-pairing" };
  else state = { kind: "ready" };

  return { state, handleArrival, pair, dismiss };
}
