// A strict reader for the workbooks that xlsx.ts writes, used only by tests. It
// shares no code with the writer. It throws on the mistakes that make Excel repair
// or refuse a file: ZIP records, XML, part types, references, order and styles.

import { crc32 } from "node:zlib"

const fail = (message) => {
  throw new Error(message)
}

/** Path -> text of every file in an uncompressed ZIP, with both records and the checksum compared. */
export function unzip(bytes) {
  const data = Buffer.from(bytes)
  const end = data.length - 22
  if (data.readUInt32LE(end) !== 0x06054b50) fail("no end of directory")
  const [count, size, start] = [data.readUInt16LE(end + 10), data.readUInt32LE(end + 12), data.readUInt32LE(end + 16)]
  if (start + size !== end) fail("the directory does not end where the file does")
  const files = new Map()
  let at = start
  let expected = 0
  for (let n = 0; n < count; n += 1) {
    if (data.readUInt32LE(at) !== 0x02014b50) fail("bad directory entry")
    const [sum, packed, length, nameLength, offset] = [data.readUInt32LE(at + 16), data.readUInt32LE(at + 20), data.readUInt32LE(at + 24), data.readUInt16LE(at + 28), data.readUInt32LE(at + 42)]
    const name = data.toString("utf8", at + 46, at + 46 + nameLength)
    if (offset !== expected) fail(`${name}: wrong offset`)
    if (data.readUInt32LE(offset) !== 0x04034b50) fail(`${name}: bad file record`)
    if (!data.subarray(offset + 4, offset + 30).equals(data.subarray(at + 6, at + 32))) fail(`${name}: the two records differ`)
    const from = offset + 30 + nameLength
    const content = data.subarray(from, from + length)
    if (packed !== length || crc32(content) !== sum) fail(`${name}: wrong size or checksum`)
    if (files.has(name)) fail(`${name}: twice`)
    files.set(name, new TextDecoder("utf-8", { fatal: true }).decode(content))
    expected = from + length
    at += 46 + nameLength
  }
  if (expected !== start || at !== end) fail("bytes left over")
  return files
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"' }
const plain = (text) => {
  if (/&(?!(?:amp|lt|gt|quot);)/.test(text)) fail(`bad entity in ${text.slice(0, 40)}`)
  return text.replace(/&(\w+);/g, (_, name) => ENTITIES[name])
}

/** Well-formed XML as { name, at, children, text }. Prefixes must be declared. */
export function parseXml(source) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Surrogate}/u.test(source)) fail("a character XML does not allow")
  const body = source.replace(/^<\?xml version="1\.0" encoding="UTF-8" standalone="yes"\?>\n/, "")
  if (body === source) fail("no XML declaration")
  const root = { name: "", at: {}, children: [], text: "" }
  const stack = [root]
  let last = 0
  for (const match of body.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>/g)) {
    const between = body.slice(last, match.index)
    if (/[<>]/.test(between)) fail(`stray < or > near ${between.slice(0, 40)}`)
    stack.at(-1).text += plain(between)
    last = match.index + match[0].length
    const [, closing, name, attributes, empty] = match
    if (closing) {
      if (stack.length === 1 || stack.pop().name !== name) fail(`</${name}> closes nothing`)
      continue
    }
    const node = { name, at: {}, children: [], text: "" }
    for (const [, key, value] of attributes.matchAll(/([\w:]+)="([^"]*)"/g)) {
      if (key in node.at) fail(`${name} has ${key} twice`)
      node.at[key] = plain(value)
    }
    for (const prefix of [name, ...Object.keys(node.at)].filter((n) => n.includes(":")).map((n) => n.split(":")[0])) {
      if (prefix !== "xmlns" && prefix !== "xml" && ![node, ...stack].some((n) => `xmlns:${prefix}` in n.at)) fail(`prefix ${prefix} is not declared`)
    }
    stack.at(-1).children.push(node)
    if (!empty) stack.push(node)
  }
  if (last !== body.length || stack.length !== 1 || root.children.length !== 1) fail("the XML does not end properly")
  return root.children[0]
}

export const child = (node, name) => node?.children.find((one) => one.name === name)
export const all = (node, name) => [...node.children.filter((one) => one.name === name), ...node.children.flatMap((one) => all(one, name))]

const SHEET_ORDER = ["sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "autoFilter", "mergeCells", "conditionalFormatting", "pageMargins", "pageSetup", "ignoredErrors", "drawing"]
const inOrder = (node, order) => {
  const places = node.children.map(({ name }) => order.indexOf(name))
  if (places.includes(-1) || places.some((place, n) => n > 0 && place < places[n - 1])) fail(`${node.name}: ${node.children.map(({ name }) => name).join(", ")} is out of order`)
}
const columnNumber = (letters) => [...letters].reduce((sum, one) => sum * 26 + one.charCodeAt(0) - 64, 0)

/** Excel reads "_x0041_" in a text as the character with that code. */
const decoded = (text) => text.replace(/_x([0-9a-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))

function readSheet(xml, styles) {
  const sheet = parseXml(xml)
  inOrder(sheet, SHEET_ORDER)
  const cells = new Map()
  let lastRow = 0
  for (const row of child(sheet, "sheetData").children) {
    const at = Number(row.at.r)
    if (!(at > lastRow)) fail(`row ${row.at.r} is out of order`)
    if (!(Number(row.at.ht) > 0 && Number(row.at.ht) <= 409)) fail(`row ${at} has a height Excel does not allow`)
    lastRow = at
    let lastColumn = 0
    for (const cell of row.children) {
      const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(cell.at.r)
      if (Number(digits) !== at || !(columnNumber(letters) > lastColumn)) fail(`cell ${cell.at.r} is out of order`)
      lastColumn = columnNumber(letters)
      const style = styles.xfs[Number(cell.at.s)] ?? fail(`cell ${cell.at.r} has no such style`)
      const [value, text, formula] = [child(cell, "v"), child(child(cell, "is"), "t"), child(cell, "f")]
      if (value && (cell.at.t || !/^-?\d+(\.\d+)?$/.test(value.text))) fail(`cell ${cell.at.r} is not a number`)
      if (text && (cell.at.t !== "inlineStr" || text.text.length > 32767 || text.text === "")) fail(`cell ${cell.at.r} is not proper text`)
      if (cell.children.length > 0 && !value && !text) fail(`cell ${cell.at.r} has no value`)
      cells.set(cell.at.r, { value: value ? Number(value.text) : text ? decoded(text.text) : null, formula: formula?.text, format: style.format, literal: style.literal })
    }
  }
  for (const { at } of all(sheet, "cfRule")) if (!(Number(at.dxfId) < styles.marks)) fail("a colour rule has no such style")
  const merges = all(sheet, "mergeCell")
  if (child(sheet, "mergeCells") && Number(child(sheet, "mergeCells").at.count) !== merges.length) fail("wrong count of merged cells")
  const covered = new Set()
  for (const { at } of merges) {
    const [, from, first, to, last] = /^([A-Z])(\d+):([A-Z])(\d+)$/.exec(at.ref) ?? fail(`cannot read the merged cells ${at.ref}`)
    for (let row = Number(first); row <= Number(last); row += 1) for (let column = columnNumber(from); column <= columnNumber(to); column += 1) {
      if (covered.has(`${column} ${row}`)) fail("merged cells overlap")
      covered.add(`${column} ${row}`)
    }
  }
  return { sheet, cells, lastRow }
}

function readStyles(xml) {
  const root = parseXml(xml)
  inOrder(root, ["numFmts", "fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles", "dxfs"])
  for (const list of root.children) if (Number(list.at.count) !== list.children.length) fail(`${list.name}: wrong count`)
  const size = (name) => child(root, name).children.length
  const formats = new Map([["0", "General"], ["49", "@"], ...(child(root, "numFmts")?.children ?? []).map(({ at }) => [at.numFmtId, at.formatCode])])
  const xfs = child(root, "cellXfs").children.map(({ at }) => {
    if (!(at.fontId < size("fonts") && at.fillId < size("fills") && at.borderId < size("borders") && formats.has(at.numFmtId))) fail("a style points nowhere")
    return { format: formats.get(at.numFmtId), literal: at.quotePrefix === "1" }
  })
  const colours = child(root, "dxfs").children.map((mark) => [all(child(mark, "font"), "color")[0].at.rgb, all(mark, "bgColor")[0].at.rgb])
  return { xfs, marks: size("dxfs"), colours }
}

const folder = (path) => path.slice(0, path.lastIndexOf("/") + 1)
const resolved = (path) => path.split("/").reduce((parts, part) => (part === ".." ? parts.slice(0, -1) : [...parts, part]), []).join("/")

const SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml"
/** What each part must be announced as, and the relation that leads to it. */
const PARTS = [
  [/^xl\/workbook\.xml$/, `${SHEET_TYPE}.sheet.main+xml`, "officeDocument"],
  [/^xl\/worksheets\/sheet\d\.xml$/, `${SHEET_TYPE}.worksheet+xml`, "worksheet"],
  [/^xl\/styles\.xml$/, `${SHEET_TYPE}.styles+xml`, "styles"],
  [/^xl\/drawings\/drawing1\.xml$/, "application/vnd.openxmlformats-officedocument.drawing+xml", "drawing"],
  [/^xl\/charts\/chart1\.xml$/, "application/vnd.openxmlformats-officedocument.drawingml.chart+xml", "chart"],
]
const partOf = (path) => PARTS.find(([name]) => name.test(path)) ?? fail(`${path} is not a part we know`)

/** The children each chart and drawing element must have, in the order of the standard. */
const EXACT = {
  "xdr:oneCellAnchor": "from ext graphicFrame clientData",
  "xdr:graphicFrame": "nvGraphicFramePr xfrm graphic",
  "c:chartSpace": "roundedCorners chart",
  "c:chart": "title autoTitleDeleted plotArea legend plotVisOnly dispBlanksAs",
  "c:plotArea": "layout barChart catAx valAx",
  "c:barChart": "barDir grouping varyColors ser ser gapWidth overlap axId axId",
  "c:ser": "idx order tx spPr invertIfNegative cat val",
  "c:catAx": "axId scaling delete axPos numFmt majorTickMark minorTickMark tickLblPos txPr crossAx crosses auto lblAlgn lblOffset noMultiLvlLbl",
  "c:valAx": "axId scaling delete axPos majorGridlines numFmt majorTickMark minorTickMark tickLblPos txPr crossAx crosses crossBetween",
  "c:legend": "legendPos overlay txPr",
}
function checkOrder(node) {
  const names = node.children.map(({ name }) => name.split(":").at(-1)).join(" ")
  if (node.name in EXACT && node.children.length > 0 && names !== EXACT[node.name]) fail(`${node.name}: ${names} is not what the standard asks for`)
  node.children.forEach(checkOrder)
}

/** Reads a whole workbook, or throws with what is wrong with it. */
export function checkWorkbook(bytes) {
  const files = unzip(bytes)
  for (const [path, xml] of files) {
    try {
      parseXml(xml)
    } catch (error) {
      fail(`${path}: ${error.message}`)
    }
  }
  const types = parseXml(files.get("[Content_Types].xml") ?? fail("no content types"))
  const typed = new Set(types.children.filter(({ name }) => name === "Override").map(({ at }) => at.PartName.slice(1)))
  for (const path of typed) if (!files.has(path)) fail(`${path} is announced but missing`)
  for (const { name, at } of types.children) if (name === "Override" && at.ContentType !== partOf(at.PartName.slice(1))[1]) fail(`${at.PartName} is announced as the wrong type`)
  const reached = new Set()
  for (const [path, xml] of files) {
    if (path.endsWith(".rels")) {
      const base = folder(path).replace(/_rels\/$/, "")
      const owner = base + path.slice(folder(path).length, -5)
      const ids = new Set()
      for (const { at } of parseXml(xml).children) {
        const target = resolved(base + at.Target)
        if (!files.has(target)) fail(`${path} points to ${target}, which is missing`)
        if (at.Type !== `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${partOf(target)[2]}`) fail(`${path} gives ${target} the wrong type`)
        if (ids.has(at.Id)) fail(`${path} uses ${at.Id} twice`)
        ids.add(at.Id)
        reached.add(target)
      }
      for (const [, id] of (files.get(owner) ?? "").matchAll(/r:id="(\w+)"/g)) if (!ids.has(id)) fail(`${owner} uses ${id}, which is missing`)
    } else if (path !== "[Content_Types].xml" && !typed.has(path)) fail(`${path} has no content type`)
  }
  for (const path of files.keys()) if (!path.endsWith(".rels") && path !== "[Content_Types].xml" && !reached.has(path)) fail(`nothing points to ${path}`)

  const styles = readStyles(files.get("xl/styles.xml"))
  const book = parseXml(files.get("xl/workbook.xml"))
  inOrder(book, ["bookViews", "sheets", "definedNames"])
  const sheets = new Map(child(book, "sheets").children.map(({ at }, n) => [at.name, readSheet(files.get(`xl/worksheets/sheet${n + 1}.xml`), styles)]))
  const names = new Map((child(book, "definedNames")?.children ?? []).map(({ at, text }) => [at.name, text]))

  for (const path of ["xl/drawings/drawing1.xml", "xl/charts/chart1.xml"]) if (files.has(path)) checkOrder(parseXml(files.get(path)))
  const chart = files.has("xl/charts/chart1.xml") ? readChart(parseXml(files.get("xl/charts/chart1.xml")), sheets) : null
  return { files, sheets, names, chart, formats: new Set(styles.xfs.map(({ format }) => format)), marks: styles.colours }
}

/** The chart's series. The values kept in the chart must be those of the cells it points to. */
function readChart(root, sheets) {
  return all(root, "c:ser").map((series) => {
    const read = (name) => {
      const reference = child(series, name).children[0]
      const [, sheet, column, first, last = first] = /^(\w+)!\$([A-Z]+)\$(\d+)(?::\$\2\$(\d+))?$/.exec(child(reference, "c:f").text) ?? fail("a chart reference we cannot read")
      const cells = Array.from({ length: last - first + 1 }, (_, n) => sheets.get(sheet).cells.get(`${column}${Number(first) + n}`)?.value)
      const kept = all(reference, "c:pt").map((point) => decoded(child(point, "c:v").text))
      if (kept.length !== cells.length || cells.some((cell, n) => String(cell) !== (typeof cell === "number" ? String(Number(kept[n])) : kept[n]))) fail(`the chart's ${name} differs from its cells`)
      return cells
    }
    return { name: read("c:tx")[0], labels: read("c:cat"), values: read("c:val") }
  })
}
