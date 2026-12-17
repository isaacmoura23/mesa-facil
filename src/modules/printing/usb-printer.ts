"use client";

import { setPaperWidth } from "./paper-width";
import type { PaperWidth } from "./types";

/**
 * Impressão térmica direta via WebUSB: sem diálogo de impressão do navegador,
 * sem driver de SO. O navegador precisa suportar WebUSB (Chrome/Edge desktop)
 * e o site precisa ser servido em HTTPS. O pareamento (escolher o dispositivo
 * USB) exige um clique do usuário e só é pedido uma vez por impressora; depois
 * fica autorizado para este site e é reencontrado sozinho.
 */

const STORAGE_KEY = "mesa-facil:usb-printer-device";

type StoredDevice = { vendorId: number; productId: number };

function readStored(): StoredDevice | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDevice>;
    if (typeof parsed.vendorId === "number" && typeof parsed.productId === "number") {
      return { vendorId: parsed.vendorId, productId: parsed.productId };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStored(device: USBDevice): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ vendorId: device.vendorId, productId: device.productId } satisfies StoredDevice),
    );
  } catch {
    // localStorage indisponível (modo privado etc.): só não lembra o dispositivo entre sessões.
  }
}

export function isUsbPrintingSupported(): boolean {
  return typeof navigator !== "undefined" && navigator.usb != null;
}

async function findAuthorizedDevice(): Promise<USBDevice | null> {
  if (!isUsbPrintingSupported()) return null;
  const devices = await navigator.usb!.getDevices();
  if (devices.length === 0) return null;
  const stored = readStored();
  if (stored) {
    const match = devices.find((d) => d.vendorId === stored.vendorId && d.productId === stored.productId);
    if (match) return match;
  }
  return devices[0];
}

export async function hasAuthorizedPrinter(): Promise<boolean> {
  return (await findAuthorizedDevice()) != null;
}

/**
 * Adivinha a largura do papel pelo nome que a própria impressora informa via USB
 * (ex.: "POS-5890C" não diz, mas muitos clones relatam algo como "POS-58" ou
 * "Printer 80mm"). Só atualiza a preferência quando o nome é inequívoco.
 */
function detectPaperWidthHint(device: USBDevice): PaperWidth | null {
  const text = `${device.productName ?? ""} ${device.manufacturerName ?? ""}`.toLowerCase();
  const is58 = /\b58\b/.test(text);
  const is80 = /\b80\b/.test(text);
  if (is58 && !is80) return "58";
  if (is80 && !is58) return "80";
  return null;
}

/** Abre o seletor nativo do navegador para o usuário escolher a impressora USB. */
export async function pairPrinter(): Promise<void> {
  if (!isUsbPrintingSupported()) throw new Error("Este navegador não suporta impressão direta via USB (WebUSB).");
  // Impressoras ESC/POS costumam anunciar a classe USB "Printer" (7); alguns clones não,
  // então se nada combinar com o filtro, mostra todos os dispositivos USB conectados.
  let device: USBDevice;
  try {
    device = await navigator.usb!.requestDevice({ filters: [{ classCode: 7 }] });
  } catch {
    device = await navigator.usb!.requestDevice({ filters: [] });
  }
  writeStored(device);
  const widthHint = detectPaperWidthHint(device);
  if (widthHint) setPaperWidth(widthHint);
}

function findBulkOutEndpoint(device: USBDevice): { interfaceNumber: number; endpointNumber: number } {
  const configs = device.configuration ? [device.configuration] : device.configurations;
  for (const config of configs) {
    for (const iface of config.interfaces) {
      for (const alt of iface.alternates) {
        const out = alt.endpoints.find((endpoint) => endpoint.direction === "out" && endpoint.type === "bulk");
        if (out) return { interfaceNumber: iface.interfaceNumber, endpointNumber: out.endpointNumber };
      }
    }
  }
  throw new Error("A impressora não tem uma saída USB compatível (bulk OUT).");
}

/**
 * Envia bytes ESC/POS já prontos para a impressora pareada. Lança erro se não
 * houver impressora pareada (chame `pairPrinter()` antes, a partir de um clique).
 */
export async function printRawToUsb(bytes: Uint8Array): Promise<void> {
  if (!isUsbPrintingSupported()) throw new Error("Este navegador não suporta impressão direta via USB (WebUSB).");
  const device = await findAuthorizedDevice();
  if (!device) throw new Error("Nenhuma impressora USB pareada. Pareie a impressora antes de imprimir.");

  await device.open();
  try {
    if (device.configuration == null) await device.selectConfiguration(1);
    const { interfaceNumber, endpointNumber } = findBulkOutEndpoint(device);
    await device.claimInterface(interfaceNumber);
    try {
      const result = await device.transferOut(endpointNumber, bytes);
      if (result.status !== "ok") throw new Error(`A impressora recusou os dados (status "${result.status}").`);
    } finally {
      await device.releaseInterface(interfaceNumber).catch(() => {});
    }
  } finally {
    await device.close().catch(() => {});
  }
}
