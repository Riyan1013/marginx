/**
 * CSV text, read and written in the browser. Nothing here knows about prices
 * or fields, and nothing is ever dropped without being reported.
 * No imports, so Node's built-in test runner can load this file directly.
 */

export type Separator = "," | ";" | "\t"
export const SEPARATORS: readonly Separator[] = [",", ";", "\t"]
export const SEPARATOR_NAMES: Record<Separator, string> = { ",": "comma", ";": "semicolon", "\t": "tab" }

export const MAX_FILE_BYTES = 2_000_000

// ---------------------------------------------------------------- bytes -> text

export type Decoded = { ok: true; text: string } | { ok: false; message: string }

const SAVE_AS = 'In Excel, choose File, Save as, "CSV UTF-8", and upload that file.'

/** UTF-8 only, with or without a BOM. Anything else is refused, never guessed. */
export function decodeCsv(bytes: Uint8Array): Decoded {
  const starts = (...head: number[]) => head.every((byte, index) => bytes[index] === byte)
  if (bytes.length === 0) return { ok: false, message: "This file is empty." }
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, message: "This file is larger than 2 MB. Keep only the columns you need, or split it." }
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0xd0, 0xcf, 0x11, 0xe0)) {
    return { ok: false, message: `This is an Excel workbook, not a CSV file. ${SAVE_AS}` }
  }
  const unreadable = { ok: false, message: `This file is not saved as UTF-8, so some characters cannot be read. ${SAVE_AS}` } as const
  if (starts(0xff, 0xfe) || starts(0xfe, 0xff)) return unreadable
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes) // also drops the BOM
    if (text.includes("\0")) return unreadable
    if (text.trim() === "") return { ok: false, message: "This file is empty." }
    return { ok: true, text }
  } catch {
    return unreadable
  }
}

// ---------------------------------------------------------------- text -> rows

export interface CsvRow {
  /** The row number a spreadsheet shows: 1 is the first row. A line break inside quotes does not count. */
  number: number
  cells: string[]
  /** The row is not written correctly, so its values cannot be trusted. */
  problem?: string
  /** A quoted value runs over several lines of the file: the first and last line. */
  lines?: [number, number]
}

export interface ParsedCsv {
  rows: CsvRow[]
  /** The row where a quote was opened and never closed: everything after it is unreliable. */
  unclosedQuoteAt: number | null
}

/** Excel's own first line, "sep=;". Excel hides it, so it does not count as a row. */
function separatorLine(text: string): { separator: Separator; rest: string } | null {
  const match = /^"?sep=([,;\t])"?[ \t]*(?:\r\n|\r|\n|$)/i.exec(text)
  return match ? { separator: match[1] as Separator, rest: text.slice(match[0].length) } : null
}

export function parseCsv(source: string, separator: Separator): ParsedCsv {
  const said = separatorLine(source)
  const text = said?.rest ?? source
  let line = said ? 2 : 1
  let firstLine = line
  const rows: CsvRow[] = []
  let cells: string[] = []
  let cell = ""
  let problem: string | undefined
  let state: "plain" | "quoted" | "closed" = "plain"
  let unclosedQuoteAt: number | null = null

  const endCell = () => {
    cells.push(cell)
    cell = ""
    state = "plain"
  }
  const endRow = () => {
    endCell()
    rows.push({ number: rows.length + 1, cells, ...(problem ? { problem } : {}), ...(line > firstLine ? { lines: [firstLine, line] } : {}) })
    cells = []
    problem = undefined
  }

  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (state === "quoted") {
      if (char === "\n" || (char === "\r" && text[at + 1] !== "\n")) line += 1
      if (char !== '"') cell += char
      else if (text[at + 1] === '"') {
        cell += '"'
        at += 1
      } else state = "closed"
    } else if (char === separator) endCell()
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[at + 1] === "\n") at += 1
      endRow()
      line += 1
      firstLine = line
    } else if (state === "closed") {
      if (char.trim() !== "") {
        problem = "There is text after a closing quote. Write a quote inside a value as two quotes."
        cell += char
      }
    } else if (char === '"' && cell.trim() === "") {
      cell = ""
      state = "quoted"
    } else cell += char
  }
  if (state === "quoted") unclosedQuoteAt = rows.length + 1
  if (cell !== "" || cells.length > 0 || state !== "plain") endRow()
  return { rows, unclosedQuoteAt }
}

export const isBlankRow = (row: CsvRow) => !row.problem && row.cells.every((cell) => cell.trim() === "")

/**
 * The separator whose header row makes the most sense: most column names
 * recognised, then most columns. Null when no separator splits the header.
 */
export function detectSeparator(text: string, recognised: (header: string[]) => number): Separator | null {
  const said = separatorLine(text)
  if (said) return said.separator
  let best: { separator: Separator; known: number; columns: number } | null = null
  for (const separator of SEPARATORS) {
    const header = parseCsv(text, separator).rows.find((row) => !isBlankRow(row))?.cells ?? []
    const candidate = { separator, known: recognised(header), columns: header.length }
    if (!best || candidate.known > best.known || (candidate.known === best.known && candidate.columns > best.columns)) best = candidate
  }
  return best && best.columns > 1 ? best.separator : null
}

// ---------------------------------------------------------------- rows -> text

/**
 * Text a spreadsheet could run as a formula: it starts with = + - or @ (also
 * full-width), possibly after spaces, or with a tab or line break.
 */
const RISKY = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/

/** A text cell that every spreadsheet shows as text. Only for text: numbers go through as they are. */
export const safeText = (text: string) => (RISKY.test(text) ? `'${text}` : text)

/** Undoes safeText, so an exported SKU reads back as itself. */
export const unsafeText = (text: string) => (text.startsWith("'") && RISKY.test(text.slice(1)) ? text.slice(1) : text)

export type CsvCell = { text: string } | { number: string }

/** Windows line endings and a BOM, which Excel needs to read accents and currency signs. */
export function writeCsv(rows: readonly CsvCell[][], separator: Separator): string {
  const quote = (text: string) => (/["\r\n\t,;]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
  // A number is written as it is; only the separator could force quotes round it.
  const one = (cell: CsvCell) => ("text" in cell ? quote(safeText(cell.text)) : cell.number.includes(separator) ? `"${cell.number}"` : cell.number)
  return `\ufeff${rows.map((row) => row.map(one).join(separator)).join("\r\n")}\r\n`
}
