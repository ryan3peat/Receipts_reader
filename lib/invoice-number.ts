const EMPTY = new Set(["NA", "NONE", "NULL", "NIL", "UNKNOWN", "NOTAPPLICABLE", "NOTAVAILABLE"])

/**
 * A comparable invoice number. Punctuation and letter case are ignored so "INV-100" and "inv 100"
 * are the same document. Blank, missing, and placeholder values are not numbers.
 */
export function normalizeInvoiceNumber(value: unknown): string | null {
  const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : value
  if (typeof raw !== "string") return null
  const compact = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
  if (compact.length < 3 || EMPTY.has(compact)) return null
  return compact
}

export function invoiceNumberOf(record: object | null | undefined): string {
  if (!record) return ""
  const bag = record as { invoiceNumber?: unknown; extra?: unknown }
  if (typeof bag.invoiceNumber === "string" && bag.invoiceNumber.trim()) return bag.invoiceNumber.trim()
  if (bag.extra && typeof bag.extra === "object" && !Array.isArray(bag.extra)) {
    const value = (bag.extra as Record<string, unknown>).invoiceNumber
    if (typeof value === "string" && value.trim()) return value.trim()
  }
  return ""
}
