import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { PrintStyles } from "@/components/printing/print-styles";

describe("PrintStyles @page", () => {
  it.each(["58", "80"] as const)("usa largura e altura válidas para %s mm (sem 'auto')", (width) => {
    const html = renderToStaticMarkup(createElement(PrintStyles, { width }));
    expect(html).toContain(`@page { size: ${width}mm 297mm; margin: 0; }`);
    expect(html).not.toMatch(/size:\s*\d+mm auto/);
  });
});
