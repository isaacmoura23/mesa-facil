import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Simula um dispositivo WebUSB (sem hardware real) para testar a lógica de
 * pareamento/reconexão/envio de `usb-printer.ts`. O teste com a impressora
 * física (POS-5890C) continua sendo manual (checklist à parte).
 */
function makeFakeDevice(overrides: Partial<USBDevice> = {}): USBDevice {
  const base: USBDevice = {
    vendorId: 0x1234,
    productId: 0x5678,
    configuration: {
      configurationValue: 1,
      interfaces: [
        {
          interfaceNumber: 0,
          alternates: [
            {
              alternateSetting: 0,
              interfaceClass: 7,
              endpoints: [
                { endpointNumber: 1, direction: "in", type: "bulk" },
                { endpointNumber: 2, direction: "out", type: "bulk" },
              ],
            },
          ],
        },
      ],
    },
    configurations: [],
    open: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    selectConfiguration: vi.fn().mockResolvedValue(undefined),
    claimInterface: vi.fn().mockResolvedValue(undefined),
    releaseInterface: vi.fn().mockResolvedValue(undefined),
    transferOut: vi.fn().mockResolvedValue({ bytesWritten: 0, status: "ok" }),
  };
  return { ...base, ...overrides };
}

/** Node 21+ já tem um `navigator` global somente leitura; precisa de `defineProperty` para trocar. */
function setGlobalNavigator(value: unknown) {
  Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
}

function installFakeUsb(device: USBDevice | null, requestResult?: USBDevice) {
  const getDevices = vi.fn().mockResolvedValue(device ? [device] : []);
  const requestDevice = vi.fn().mockResolvedValue(requestResult ?? device);
  setGlobalNavigator({ usb: { getDevices, requestDevice } });
  return { getDevices, requestDevice };
}

/** O ambiente de teste roda em Node puro, sem `localStorage`; simula o suficiente do Storage. */
function installFakeLocalStorage() {
  const store = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  installFakeLocalStorage();
});

describe("usb-printer", () => {
  it("isUsbPrintingSupported é false sem navigator.usb", async () => {
    setGlobalNavigator({});
    const { isUsbPrintingSupported } = await import("@/modules/printing/usb-printer");
    expect(isUsbPrintingSupported()).toBe(false);
  });

  it("hasAuthorizedPrinter é false quando nenhum dispositivo já foi autorizado", async () => {
    installFakeUsb(null);
    const { hasAuthorizedPrinter } = await import("@/modules/printing/usb-printer");
    expect(await hasAuthorizedPrinter()).toBe(false);
  });

  it("printRawToUsb usa o dispositivo já autorizado sem pedir pareamento de novo", async () => {
    const device = makeFakeDevice();
    const { requestDevice } = installFakeUsb(device);
    const { printRawToUsb } = await import("@/modules/printing/usb-printer");

    await printRawToUsb(new Uint8Array([1, 2, 3]));

    expect(requestDevice).not.toHaveBeenCalled();
    expect(device.open).toHaveBeenCalledTimes(1);
    expect(device.claimInterface).toHaveBeenCalledWith(0);
    expect(device.transferOut).toHaveBeenCalledWith(2, new Uint8Array([1, 2, 3]));
    expect(device.releaseInterface).toHaveBeenCalledWith(0);
    expect(device.close).toHaveBeenCalledTimes(1);
  });

  it("printRawToUsb lança erro claro quando não há impressora pareada", async () => {
    installFakeUsb(null);
    const { printRawToUsb } = await import("@/modules/printing/usb-printer");

    await expect(printRawToUsb(new Uint8Array([1]))).rejects.toThrow(/Nenhuma impressora USB pareada/);
  });

  it("printRawToUsb lança erro quando o dispositivo não tem endpoint bulk OUT", async () => {
    const device = makeFakeDevice({
      configuration: {
        configurationValue: 1,
        interfaces: [
          { interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [] }] },
        ],
      },
    });
    installFakeUsb(device);
    const { printRawToUsb } = await import("@/modules/printing/usb-printer");

    await expect(printRawToUsb(new Uint8Array([1]))).rejects.toThrow(/saída USB compatível/);
    // mesmo falhando ao achar o endpoint, a conexão USB tem que ser fechada.
    expect(device.close).toHaveBeenCalledTimes(1);
  });

  it("printRawToUsb lança erro quando a impressora recusa os dados (status != ok)", async () => {
    const device = makeFakeDevice({
      transferOut: vi.fn().mockResolvedValue({ bytesWritten: 0, status: "stall" }),
    });
    installFakeUsb(device);
    const { printRawToUsb } = await import("@/modules/printing/usb-printer");

    await expect(printRawToUsb(new Uint8Array([1]))).rejects.toThrow(/recusou os dados/);
    expect(device.releaseInterface).toHaveBeenCalledWith(0);
    expect(device.close).toHaveBeenCalledTimes(1);
  });

  it("pairPrinter guarda o dispositivo escolhido para reconexão futura", async () => {
    const device = makeFakeDevice({ vendorId: 0xaaaa, productId: 0xbbbb });
    installFakeUsb(null, device);
    const { pairPrinter, hasAuthorizedPrinter } = await import("@/modules/printing/usb-printer");

    await pairPrinter();
    expect(localStorage.getItem("mesa-facil:usb-printer-device")).toContain("43690"); // 0xaaaa em decimal

    // depois de parear, getDevices já devolve o aparelho (simulando reconexão do navegador).
    installFakeUsb(device);
    expect(await hasAuthorizedPrinter()).toBe(true);
  });

  it("pairPrinter ajusta a largura do papel quando o nome da impressora diz '58mm'", async () => {
    const device = makeFakeDevice({ productName: "POS-58 Printer" });
    installFakeUsb(null, device);
    const { pairPrinter } = await import("@/modules/printing/usb-printer");
    const { getPaperWidthSnapshot } = await import("@/modules/printing/paper-width");

    await pairPrinter();
    expect(getPaperWidthSnapshot()).toBe("58");
  });

  it("pairPrinter ajusta a largura do papel quando o nome da impressora diz '80mm'", async () => {
    const device = makeFakeDevice({ manufacturerName: "Generic 80mm Thermal" });
    installFakeUsb(null, device);
    const { pairPrinter } = await import("@/modules/printing/usb-printer");
    const { getPaperWidthSnapshot } = await import("@/modules/printing/paper-width");

    await pairPrinter();
    expect(getPaperWidthSnapshot()).toBe("80");
  });

  it("pairPrinter não mexe na largura do papel quando o nome não diz nada (ex.: só o modelo)", async () => {
    const device = makeFakeDevice({ productName: "POS-5890C" });
    installFakeUsb(null, device);
    const { pairPrinter } = await import("@/modules/printing/usb-printer");
    const { getPaperWidthSnapshot } = await import("@/modules/printing/paper-width");

    await pairPrinter();
    expect(getPaperWidthSnapshot()).toBe("80"); // padrão, sem pista: fica como estava
  });
});
