/**
 * Monta comandos ESC/POS brutos para impressoras térmicas de cupom/comanda.
 * Texto é convertido para CP850 (Latin-1 multilíngue), a página de código mais
 * comum nos clones ESC/POS vendidos no Brasil; caracteres fora dela caem para
 * uma versão sem acento em vez de virar lixo no papel.
 */

const ESC = 0x1b;
const GS = 0x1d;

/** Acentos/õ/ç comuns em pt-BR -> byte CP850. Fora daqui, tenta sem acento. */
const CP850: Record<string, number> = {
  "Ç": 0x80, "ü": 0x81, "é": 0x82, "â": 0x83, "ä": 0x84, "à": 0x85, "å": 0x86, "ç": 0x87,
  "ê": 0x88, "ë": 0x89, "è": 0x8a, "ï": 0x8b, "î": 0x8c, "ì": 0x8d, "Ä": 0x8e, "Å": 0x8f,
  "É": 0x90, "ô": 0x93, "ö": 0x94, "ò": 0x95, "û": 0x96, "ù": 0x97, "ÿ": 0x98, "Ö": 0x99,
  "Ü": 0x9a, "á": 0xa0, "í": 0xa1, "ó": 0xa2, "ú": 0xa3, "ñ": 0xa4, "Ñ": 0xa5, "ª": 0xa6,
  "º": 0xa7, "¿": 0xa8, "Á": 0xb5, "Â": 0xb6, "À": 0xb7, "ã": 0xc6, "Ã": 0xc7, "Ê": 0xd2,
  "Ë": 0xd3, "È": 0xd4, "ı": 0xd5, "Í": 0xd6, "Î": 0xd7, "Ï": 0xd8, "Ì": 0xde, "Ó": 0xe0,
  "ß": 0xe1, "Ô": 0xe2, "Ò": 0xe3, "õ": 0xe4, "Õ": 0xe5, "Ú": 0xe9, "Û": 0xea, "Ù": 0xeb,
  "Ý": 0xed,
};

/** Tira acento (á -> a) usando normalização Unicode, para o que não está no CP850 acima. */
function stripDiacritics(char: string): string {
  return char.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function encodeCp850(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    // Espaço sem quebra (U+00A0, usado por Intl entre "R$" e o valor) e espaços finos viram espaço comum;
    // fora do CP850 eles saíam como "?" no papel ("R$?27,00").
    if (code === 0xa0 || code === 0x202f || code === 0x2007 || code === 0x2009) {
      bytes.push(0x20);
      continue;
    }
    if (code < 128) {
      bytes.push(code);
      continue;
    }
    const mapped = CP850[char];
    if (mapped != null) {
      bytes.push(mapped);
      continue;
    }
    const plain = stripDiacritics(char);
    const plainCode = plain.codePointAt(0) ?? 0x3f;
    bytes.push(plainCode < 128 ? plainCode : 0x3f);
  }
  return bytes;
}

export type Align = "left" | "center" | "right";
const ALIGN_CODE: Record<Align, number> = { left: 0, center: 1, right: 2 };

/** Codepage 2 = PC850 (Multilingual) na tabela padrão ESC/POS (Epson e compatíveis). */
const CODEPAGE_CP850 = 2;

export class EscPosBuilder {
  private bytes: number[] = [];

  init(): this {
    this.bytes.push(ESC, 0x40, ESC, 0x74, CODEPAGE_CP850);
    return this;
  }

  align(value: Align): this {
    this.bytes.push(ESC, 0x61, ALIGN_CODE[value]);
    return this;
  }

  bold(on: boolean): this {
    this.bytes.push(ESC, 0x45, on ? 1 : 0);
    return this;
  }

  doubleHeight(on: boolean): this {
    this.bytes.push(GS, 0x21, on ? 0x01 : 0x00);
    return this;
  }

  text(value: string): this {
    this.bytes.push(...encodeCp850(value));
    return this;
  }

  line(value = ""): this {
    return this.text(value).text("\n");
  }

  feed(lines = 1): this {
    this.bytes.push(ESC, 0x64, lines);
    return this;
  }

  /** Corte total do papel (GS V 0). Impressoras sem guilhotina ignoram o comando. */
  cut(): this {
    this.bytes.push(GS, 0x56, 0x00);
    return this;
  }

  build(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}
