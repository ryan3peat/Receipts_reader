import { PDFDocument } from "pdf-lib"
import sharp from "sharp"

export const RECEIPT_EXPORT_NAME_MAX = 50

/** Same source as the SAP workbook Description column: name, then description. */
export function receiptExportDescription(receipt: {
  name?: string | null
  description?: string | null
}): string {
  const name = (receipt.name || "").trim()
  const description = (receipt.description || "").trim()
  return name || description
}

/**
 * Turn a Description value into a safe ZIP entry base name, capped at 50 characters.
 * Does not include the .pdf extension.
 */
export function receiptExportBaseName(description: string, max = RECEIPT_EXPORT_NAME_MAX): string {
  const cleaned = description
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  const sliced = (cleaned || "receipt").slice(0, max).trim()
  const withoutTrailing = sliced.replace(/[. ]+$/g, "")
  return withoutTrailing || "receipt"
}

/**
 * Assign unique .pdf filenames. Shared Description values get " (2)", " (3)", …
 * The Description part stays capped; the uniqueness suffix may push past 50.
 */
export function uniqueReceiptPdfNames(baseNames: string[]): string[] {
  const seen = new Map<string, number>()
  return baseNames.map((base) => {
    const key = base.toLowerCase()
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count === 1) return `${base}.pdf`
    return `${base} (${count}).pdf`
  })
}

function isPdf(mimetype: string, filename: string) {
  const type = mimetype.toLowerCase()
  if (type === "application/pdf" || type.endsWith("/pdf")) return true
  return pathExt(filename).toLowerCase() === ".pdf"
}

function isImage(mimetype: string, filename: string) {
  if (mimetype.toLowerCase().startsWith("image/")) return true
  return [".png", ".jpg", ".jpeg", ".webp", ".gif", ".tif", ".tiff", ".bmp", ".heic", ".avif"].includes(
    pathExt(filename).toLowerCase()
  )
}

function pathExt(filename: string) {
  const match = /\.[^.]+$/.exec(filename)
  return match ? match[0] : ""
}

/**
 * Convert a stored receipt to PDF bytes.
 * PDFs are kept as-is. Images become a single-page PDF.
 * Returns null when the format cannot be converted (e.g. Office docs).
 */
export async function receiptBytesToPdf(
  bytes: Buffer,
  mimetype: string,
  filename = ""
): Promise<Buffer | null> {
  if (isPdf(mimetype, filename)) {
    try {
      // Re-save so corrupt / encrypted uploads fail here instead of in the zip.
      const loaded = await PDFDocument.load(bytes, { ignoreEncryption: true })
      return Buffer.from(await loaded.save())
    } catch {
      return Buffer.from(bytes)
    }
  }

  if (!isImage(mimetype, filename)) return null

  try {
    const type = mimetype.toLowerCase()
    const pdf = await PDFDocument.create()
    let embedded
    if (type === "image/png" || pathExt(filename).toLowerCase() === ".png") {
      embedded = await pdf.embedPng(bytes)
    } else if (
      type === "image/jpeg" ||
      type === "image/jpg" ||
      [".jpg", ".jpeg"].includes(pathExt(filename).toLowerCase())
    ) {
      embedded = await pdf.embedJpg(bytes)
    } else {
      const png = await sharp(bytes).rotate().png().toBuffer()
      embedded = await pdf.embedPng(png)
    }
    const page = pdf.addPage([embedded.width, embedded.height])
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: embedded.width,
      height: embedded.height,
    })
    return Buffer.from(await pdf.save())
  } catch (error) {
    console.error("Could not convert receipt image to PDF:", filename, error)
    return null
  }
}

export function receiptExportZipName(employeeName: string, month: string | null) {
  const person = (employeeName || "cardholder").replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").trim() || "cardholder"
  const period = month || "undated"
  return `Receipts ${person} ${period}.zip`
}
