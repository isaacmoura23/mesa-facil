"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Info, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import type { AppSupabaseClient } from "@/lib/supabase/types";
import type { OperationsOrder } from "@/modules/operations/types";
import {
  getPaperWidthServerSnapshot,
  getPaperWidthSnapshot,
  setPaperWidth,
  subscribePaperWidth,
} from "@/modules/printing/paper-width";
import { markPrintJob, requestPrint } from "@/modules/printing/rpc";
import { dispatchCount, recordDispatch } from "@/modules/printing/session-log";
import { buildTicketBytes } from "@/modules/printing/ticket-text";
import {
  DOCUMENT_LABELS,
  PAPER_WIDTHS,
  type PaperWidth,
  type PrintDocumentType,
  type PrintPayload,
} from "@/modules/printing/types";
import { hasAuthorizedPrinter, isUsbPrintingSupported, pairPrinter, printRawToUsb } from "@/modules/printing/usb-printer";
import { PrintDocument } from "./print-document";
import { PrintStyles } from "./print-styles";
import { Segmented } from "./segmented";

export type PrintDialogProps = {
  order: OperationsOrder;
  /** Documentos que este chamador pode escolher (o primeiro é o padrão). */
  documentTypes: readonly PrintDocumentType[];
  onClose: () => void;
};

type Phase = "idle" | "requesting" | "printing" | "opened" | "failed";

type Job = { id: string; payload: PrintPayload; copy: number };

const WIDTH_LABELS: Record<PaperWidth, string> = { "80": "80 mm (padrão)", "58": "58 mm" };

/**
 * Diálogo de impressão. Fluxo: "Enviar para impressão" chama `request_print`
 * (o servidor registra quem/quando e devolve o payload) -> o documento é
 * renderizado -> `window.print()` abre o diálogo do navegador -> `mark_print_job`
 * DISPATCHED. Nada aqui afirma que o papel saiu: só que o diálogo foi aberto.
 */
export function PrintDialog({ order, documentTypes, onClose }: PrintDialogProps) {
  const supabase = useMemo<AppSupabaseClient>(() => createClient(), []);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const helpId = useId();
  const width = useSyncExternalStore(subscribePaperWidth, getPaperWidthSnapshot, getPaperWidthServerSnapshot);
  const [documentType, setDocumentType] = useState<PrintDocumentType>(documentTypes[0] ?? "KITCHEN_TICKET");
  const [phase, setPhase] = useState<Phase>("idle");
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [sent, setSent] = useState(() => dispatchCount(order.id));
  const printedJobRef = useRef<string | null>(null);
  const fromSite = order.source === "PUBLIC_WEB";
  const [method, setMethod] = useState<"browser" | "usb">("browser");
  const [usbSupported, setUsbSupported] = useState(false);
  const [usbPaired, setUsbPaired] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (!isUsbPrintingSupported()) return;
    let cancelled = false;
    hasAuthorizedPrinter()
      .then((paired) => {
        if (cancelled) return;
        setUsbSupported(true);
        setUsbPaired(paired);
      })
      .catch(() => {
        if (cancelled) return;
        setUsbSupported(true);
        setUsbPaired(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const busy = phase === "requesting" || phase === "printing";

  async function send() {
    if (busy) return;
    setMethod("browser");
    setPhase("requesting");
    setError(null);
    setWarning(null);
    try {
      const result = await requestPrint(supabase, order.id, documentType);
      setJob({ id: result.job_id, payload: result.payload, copy: sent + 1 });
      setPhase("printing");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível pedir a impressão.");
      setPhase("failed");
    }
  }

  /** Imprime direto na impressora térmica USB pareada, sem abrir o diálogo do navegador. */
  async function sendUsb() {
    if (busy) return;
    setMethod("usb");
    setPhase("requesting");
    setError(null);
    setWarning(null);
    let jobId: string | null = null;
    try {
      if (!(await hasAuthorizedPrinter())) await pairPrinter();
      setUsbPaired(true);
      const result = await requestPrint(supabase, order.id, documentType);
      jobId = result.job_id;
      const copy = sent + 1;
      setJob({ id: result.job_id, payload: result.payload, copy });
      setPhase("printing");
      const bytes = buildTicketBytes(result.payload, width, copy, { fromSite });
      await printRawToUsb(bytes);
      await markPrintJob(supabase, result.job_id, "DISPATCHED");
      setSent(recordDispatch(order.id));
      setPhase("opened");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Não foi possível imprimir via USB.";
      if (jobId) {
        try {
          await markPrintJob(supabase, jobId, "FAILED");
        } catch {
          // já mostramos o erro principal; o status no servidor fica sem fechamento.
        }
      }
      setError(message);
      setPhase("failed");
    }
  }

  // Com o documento já renderizado, abre o diálogo do navegador e registra o resultado.
  // (o fluxo USB direto cuida da própria impressão em `sendUsb`, sem passar por aqui.)
  useEffect(() => {
    if (phase !== "printing" || !job || method !== "browser") return;
    let frame = 0;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (printedJobRef.current === job.id) return;
        printedJobRef.current = job.id;
        void (async () => {
          let failure: string | null = null;
          try {
            window.print();
          } catch (cause) {
            failure = cause instanceof Error ? cause.message : "O navegador não abriu a impressão.";
          }
          try {
            await markPrintJob(supabase, job.id, failure ? "FAILED" : "DISPATCHED");
          } catch (cause) {
            setWarning(
              `${cause instanceof Error ? cause.message : "Falha ao registrar."} O pedido de impressão ficou sem o estado final no servidor.`,
            );
          }
          if (failure) {
            setError(`Não foi possível abrir a impressão: ${failure}`);
            setPhase("failed");
          } else {
            setSent(recordDispatch(order.id));
            setPhase("opened");
          }
        })();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [phase, job, method, supabase, order.id]);

  const options = documentTypes.map((type) => ({ value: type, label: DOCUMENT_LABELS[type] }));
  const widthOptions = PAPER_WIDTHS.map((value) => ({ value, label: WIDTH_LABELS[value] }));
  const again = sent > 0 || phase === "opened" || phase === "failed";

  return (
    <>
      <PrintStyles width={width} />
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={helpId}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) onClose();
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current && !busy) onClose();
        }}
        className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-card border border-line bg-surface p-0 text-fg shadow-pop"
      >
        <div className="flex flex-col gap-5 p-5 sm:p-6">
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold">
                {again ? "Reimprimir" : "Imprimir"} pedido #{order.order_number}
              </h2>
              <p id={helpId} className="mt-1 text-sm leading-relaxed text-muted">
                Abre o diálogo de impressão do navegador. Escolha a impressora térmica nele.
              </p>
            </div>
            <Button variant="ghost" size="md" onClick={onClose} disabled={busy} aria-label="Fechar" className="-mr-2 px-3">
              <X aria-hidden="true" className="size-5" />
            </Button>
          </header>

          {options.length > 1 ? (
            <Segmented legend="Documento" value={documentType} options={options} onChange={setDocumentType} disabled={busy} />
          ) : (
            <p className="text-sm font-medium">{DOCUMENT_LABELS[documentType]}</p>
          )}
          <Segmented
            legend="Largura do papel"
            value={width}
            options={widthOptions}
            onChange={setPaperWidth}
            disabled={phase === "printing"}
          />

          <div role="status" aria-live="polite" className="min-h-6 text-sm">
            {phase === "requesting" ? (
              <p className="text-muted">
                {method === "usb" && !usbPaired ? "Aguardando você escolher a impressora USB..." : "Registrando o pedido de impressão..."}
              </p>
            ) : null}
            {phase === "printing" && method === "browser" ? <p className="text-muted">Abrindo o diálogo de impressão...</p> : null}
            {phase === "printing" && method === "usb" ? <p className="text-muted">Enviando para a impressora USB...</p> : null}
            {phase === "opened" && method === "browser" ? (
              <p className="font-medium text-accent-soft-fg">
                Enviado para impressão: o diálogo de impressão foi aberto. Confira o papel na impressora.
              </p>
            ) : null}
            {phase === "opened" && method === "usb" ? (
              <p className="font-medium text-accent-soft-fg">Impresso direto na impressora USB. Confira o papel.</p>
            ) : null}
            {warning ? <p className="mt-1 text-warning-soft-fg">{warning}</p> : null}
          </div>
          {phase === "failed" && error ? (
            <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger-soft-fg">
              {error}
            </p>
          ) : null}

          {job ? (
            <section aria-label="Prévia do documento" className="overflow-x-auto rounded-control border border-line bg-surface-2 p-3">
              <div className="mx-auto w-fit shadow-card">
                <PrintDocument payload={job.payload} width={width} copyNumber={job.copy} fromSite={fromSite} />
              </div>
            </section>
          ) : null}

          <details className="group rounded-control border border-line px-3 py-2 text-sm">
            <summary className="flex cursor-pointer items-center gap-2 font-medium">
              <Info aria-hidden="true" className="size-4 shrink-0 text-muted" />
              Sobre a impressão
            </summary>
            <div className="mt-2 flex flex-col gap-2 leading-relaxed text-muted">
              <p>
                O sistema registra cada pedido de impressão (quem pediu e quando), mas não sabe com certeza se o papel saiu: ele só
                sabe que a impressão foi enviada ao navegador ou à impressora USB.
              </p>
              {usbSupported ? (
                <p>
                  Impressão direta por USB: no primeiro uso, o navegador pede para escolher a impressora térmica na lista de
                  dispositivos USB; depois disso ela imprime sozinha a cada clique, sem abrir diálogo nenhum.
                </p>
              ) : (
                <p>
                  Este navegador não suporta impressão direta por USB (WebUSB). Use o Chrome ou o Edge no computador ligado à
                  impressora para imprimir com um clique só.
                </p>
              )}
              <p>Reimprimir cria um novo pedido de impressão. Nunca cria outro pedido nem outra comanda.</p>
            </div>
          </details>

          <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <Button variant="secondary" size="lg" onClick={onClose} disabled={busy}>
              Fechar
            </Button>
            {usbSupported ? (
              <>
                <Button variant="secondary" size="lg" onClick={() => void send()} disabled={busy}>
                  Abrir diálogo do navegador
                </Button>
                <Button size="lg" onClick={() => void sendUsb()} loading={busy && method === "usb"} disabled={busy && method !== "usb"}>
                  <Printer aria-hidden="true" className="size-4" />
                  {again ? "Reimprimir" : usbPaired ? "Imprimir" : "Parear e imprimir"}
                </Button>
              </>
            ) : (
              <Button size="lg" onClick={() => void send()} loading={busy}>
                <Printer aria-hidden="true" className="size-4" />
                {again ? "Reimprimir" : "Enviar para impressão"}
              </Button>
            )}
          </footer>
        </div>
      </dialog>

      {job ? (
        <div className="tp-print-only" aria-hidden="true">
          <PrintDocument payload={job.payload} width={width} copyNumber={job.copy} fromSite={fromSite} />
        </div>
      ) : null}
    </>
  );
}
