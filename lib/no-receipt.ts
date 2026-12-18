import { normalizeDocumentKind } from "@/lib/document-kind"

export const NO_RECEIPT_REASONS = ["refund", "tolls", "transaction_fee", "lost_receipt", "other"] as const

export type NoReceiptReason = (typeof NO_RECEIPT_REASONS)[number]

export const NO_RECEIPT_LABELS: Record<NoReceiptReason, string> = {
  refund: "Refund",
  tolls: "Tolls",
  transaction_fee: "Transaction Fee",
  lost_receipt: "Lost Receipt",
  other: "Other",
}

const NOTE_MAX = 200

export function isNoReceiptReason(value: unknown): value is NoReceiptReason {
  return typeof value === "string" && (NO_RECEIPT_REASONS as readonly string[]).includes(value)
}

export function noReceiptLabel(reason: string | null | undefined): string {
  if (!reason) return ""
  return isNoReceiptReason(reason) ? NO_RECEIPT_LABELS[reason] : reason
}

export function parseNoReceipt(
  reason: unknown,
  note: unknown
): { ok: true; reason: NoReceiptReason; note: string | null } | { ok: false; error: string } {
  if (!isNoReceiptReason(reason)) return { ok: false, error: "Choose a reason." }
  const typed = typeof note === "string" ? note.trim() : ""
  if (reason === "other") {
    if (!typed) return { ok: false, error: "Type the reason." }
    if (typed.length > NOTE_MAX) return { ok: false, error: "Reason must be 200 characters or fewer." }
    return { ok: true, reason, note: typed }
  }
  return { ok: true, reason, note: null }
}

export function noReceiptFromExtra(extra: unknown): { reason: string; note: string } {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return { reason: "", note: "" }
  const bag = extra as Record<string, unknown>
  return {
    reason: typeof bag.noReceiptReason === "string" ? bag.noReceiptReason : "",
    note: typeof bag.noReceiptNote === "string" ? bag.noReceiptNote : "",
  }
}

/** Empty when the document is not marked No receipt, otherwise the reason error. */
export function noReceiptSaveError(data: object): string | null {
  const bag = data as { documentKind?: unknown; noReceiptReason?: unknown; noReceiptNote?: unknown }
  if (normalizeDocumentKind(bag.documentKind) !== "no_receipt") return null
  const parsed = parseNoReceipt(bag.noReceiptReason, bag.noReceiptNote)
  return parsed.ok ? null : parsed.error
}

/** A card purchase still needs a receipt until one is attached or the cardholder marks a reason. */
export function chargeNeedsReceipt(line: {
  kind: string
  transactionId?: string | null
  noReceiptReason?: string | null
}) {
  return line.kind === "purchase" && !line.transactionId && !line.noReceiptReason
}
