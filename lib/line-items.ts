export type LineItem = {
  name: string
  description?: string
  total: number
  currencyCode?: string
  categoryCode?: string
  departmentCode?: string
  hasGst: boolean
  vat?: number
  vat_rate?: number
  [key: string]: unknown
}

export type SapLineItem = {
  name: string
  totalCents: number
  categoryCode: string | null
  departmentCode: string | null
  hasGst: boolean
}

export type SplitMode = "percent" | "line_items"

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number.parseFloat(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

/**
 * Determines whether Australian GST applies to a line item.
 * - Explicit boolean `hasGst` (from AI or Accounts override) wins.
 * - Woolworths / IGA receipts mark taxable items with `*` at the front.
 * - Coles receipts mark taxable items with `%` next to the item (leading `%` or trailing standalone `%`).
 * - Falls back to item-level vat/vat_rate, then receipt-level GST rate.
 */
export function hasSupermarketGstMarker(name: string): boolean {
  const trimmed = name.trim()
  return /^[*%]/.test(trimmed) || /(?:^|\s)%$/.test(trimmed)
}

export function detectItemGst(
  item: Record<string, unknown>,
  receiptDefaultGst = false
): boolean {
  if (typeof item.hasGst === "boolean") return item.hasGst
  const name = typeof item.name === "string" ? item.name.trim() : ""
  if (hasSupermarketGstMarker(name)) return true
  const itemVat = toNumber(item.vat)
  if (itemVat > 0) return true
  const itemRate = toNumber(item.vat_rate)
  if (itemRate === 10) return true
  if (itemRate === 0 && item.vat_rate !== undefined && item.vat_rate !== "") return false
  return receiptDefaultGst
}

export function normalizeLineItems(
  rawItems: unknown,
  defaults: {
    categoryCode?: string
    departmentCode?: string
    currencyCode?: string
    receiptDefaultGst?: boolean
  } = {}
): LineItem[] {
  if (!Array.isArray(rawItems)) return []
  return rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => {
      const name = typeof item.name === "string" ? item.name : ""
      const description = typeof item.description === "string" ? item.description : ""
      const total = toNumber(item.total)
      const categoryCode =
        typeof item.categoryCode === "string" && item.categoryCode.trim()
          ? item.categoryCode.trim()
          : defaults.categoryCode || ""
      const departmentCode =
        typeof item.departmentCode === "string" && item.departmentCode.trim()
          ? item.departmentCode.trim()
          : defaults.departmentCode || ""
      const currencyCode =
        typeof item.currencyCode === "string" && item.currencyCode.trim()
          ? item.currencyCode.trim()
          : defaults.currencyCode || ""
      const hasGst = detectItemGst(item, defaults.receiptDefaultGst ?? false)
      return {
        ...item,
        name,
        description,
        total,
        currencyCode,
        categoryCode,
        departmentCode,
        hasGst,
      }
    })
}

/** Total Australian GST (1/11th of GST-inclusive price) across all items with `hasGst === true`, in dollars. */
export function calculateGstFromLineItems(items: Pick<LineItem, "total" | "hasGst">[]): number {
  const gstCents = items.reduce((sum, item) => {
    if (!item.hasGst) return sum
    const itemCents = Math.round(toNumber(item.total) * 100)
    if (itemCents <= 0) return sum
    return sum + Math.round(itemCents / 11)
  }, 0)
  return Math.round(gstCents) / 100
}

export function toSapLineItems(rawItems: unknown): SapLineItem[] {
  if (!Array.isArray(rawItems)) return []
  return rawItems.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return []
    const item = raw as Record<string, unknown>
    const total = toNumber(item.total)
    if (total <= 0) return []
    const name = typeof item.name === "string" ? item.name.trim() : ""
    const categoryCode =
      typeof item.categoryCode === "string" && item.categoryCode.trim() ? item.categoryCode.trim() : null
    const departmentCode =
      typeof item.departmentCode === "string" && item.departmentCode.trim() ? item.departmentCode.trim() : null
    return [
      {
        name,
        totalCents: Math.round(total * 100),
        categoryCode,
        departmentCode,
        hasGst: detectItemGst(item, false),
      },
    ]
  })
}

export function readSplitMode(extra: unknown): SplitMode {
  if (extra && typeof extra === "object" && (extra as Record<string, unknown>).splitMode === "line_items") {
    return "line_items"
  }
  return "percent"
}
