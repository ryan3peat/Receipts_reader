// Pure rules for files that show more than one receipt, such as several receipts photographed together.

function hasContent(value: unknown) {
  if (typeof value === "string") return value.trim().length > 0
  if (typeof value === "number") return Number.isFinite(value) && value !== 0
  return false
}

/**
 * The receipts the model found in one file. Only more than one counts, so a normal receipt, even one with
 * many line items, always gives an empty list. Entries with nothing filled in are ignored.
 */
export function receiptsInOutput(output: unknown): Record<string, unknown>[] {
  if (!output || typeof output !== "object") return []
  const raw = (output as Record<string, unknown>).receipts
  if (!Array.isArray(raw)) return []
  const receipts = raw.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item) && Object.values(item).some(hasContent)
  )
  return receipts.length > 1 ? receipts : []
}

/** Names for the files made from one image, keeping the extension so the preview still opens. */
export function receiptFilename(filename: string, index: number) {
  const dot = filename.lastIndexOf(".")
  const hasExtension = dot > 0 && dot < filename.length - 1
  const stem = hasExtension ? filename.slice(0, dot) : filename
  const extension = hasExtension ? filename.slice(dot) : ""
  return `${stem}-receipt-${index + 1}${extension}`
}
