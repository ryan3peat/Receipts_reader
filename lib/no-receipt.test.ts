import { describe, expect, it } from "vitest"
import { chargeNeedsReceipt, decideReceiptLink, noReceiptSaveError, parseNoReceipt } from "./no-receipt"

describe("parseNoReceipt", () => {
  it("accepts the fixed reasons and ignores a note", () => {
    expect(parseNoReceipt("refund", "ignored")).toEqual({ ok: true, reason: "refund", note: null })
    expect(parseNoReceipt("tolls", "")).toEqual({ ok: true, reason: "tolls", note: null })
    expect(parseNoReceipt("transaction_fee", "")).toEqual({ ok: true, reason: "transaction_fee", note: null })
    expect(parseNoReceipt("lost_receipt", "")).toEqual({ ok: true, reason: "lost_receipt", note: null })
  })

  it("requires text for Other", () => {
    expect(parseNoReceipt("other", "   ")).toEqual({ ok: false, error: "Type the reason." })
    expect(parseNoReceipt("other", "Hotel reversed the charge")).toEqual({
      ok: true,
      reason: "other",
      note: "Hotel reversed the charge",
    })
  })

  it("rejects an unknown reason", () => {
    expect(parseNoReceipt("personal", "")).toEqual({ ok: false, error: "Choose a reason." })
  })
})

describe("noReceiptSaveError", () => {
  it("asks for a reason only when the document is No receipt", () => {
    expect(noReceiptSaveError({ documentKind: "invoice" })).toBeNull()
    expect(noReceiptSaveError({ documentKind: "no_receipt" })).toBe("Choose a reason.")
    expect(noReceiptSaveError({ documentKind: "no_receipt", noReceiptReason: "refund" })).toBeNull()
    expect(noReceiptSaveError({ documentKind: "No receipt", noReceiptReason: "other" })).toBe("Type the reason.")
  })
})

describe("chargeNeedsReceipt", () => {
  it("stops asking once a reason is saved", () => {
    expect(chargeNeedsReceipt({ kind: "purchase", transactionId: null, noReceiptReason: null })).toBe(true)
    expect(chargeNeedsReceipt({ kind: "purchase", transactionId: null, noReceiptReason: "tolls" })).toBe(false)
    expect(chargeNeedsReceipt({ kind: "purchase", transactionId: "tx", noReceiptReason: null })).toBe(false)
    expect(chargeNeedsReceipt({ kind: "fee", transactionId: null, noReceiptReason: null })).toBe(false)
  })

  it("opens the charge again when admin marks it pending", () => {
    expect(
      chargeNeedsReceipt({ kind: "purchase", transactionId: null, noReceiptReason: "lost_receipt", receiptPending: true })
    ).toBe(true)
  })
})

describe("decideReceiptLink", () => {
  const saved = new Date("2026-12-18T00:00:00.000Z")
  const later = new Date("2026-12-18T02:00:00.000Z")
  const noReceipt = { documentKind: "no_receipt", noReceiptReason: "lost_receipt", noReceiptNote: "" }

  it("crosses off the charge when the saved document is No receipt", () => {
    expect(
      decideReceiptLink({
        kind: "purchase",
        matchedTransactionId: "tx",
        current: { noReceiptReason: null, noReceiptNote: null, receiptPendingAt: null },
        matched: { updatedAt: saved, extra: noReceipt },
      })
    ).toMatchObject({ transactionId: "tx", noReceiptReason: "lost_receipt", receiptPendingAt: null })
  })

  it("keeps an admin pending decision ahead of an older No receipt", () => {
    expect(
      decideReceiptLink({
        kind: "purchase",
        matchedTransactionId: "tx",
        current: { noReceiptReason: null, noReceiptNote: null, receiptPendingAt: later },
        matched: { updatedAt: saved, extra: noReceipt },
      })
    ).toMatchObject({ transactionId: null, noReceiptReason: null, receiptPendingAt: later })
  })

  it("accepts a No receipt saved after admin sent it back", () => {
    expect(
      decideReceiptLink({
        kind: "purchase",
        matchedTransactionId: "tx",
        current: { noReceiptReason: null, noReceiptNote: null, receiptPendingAt: saved },
        matched: { updatedAt: later, extra: noReceipt },
      }).receiptPendingAt
    ).toBeNull()
  })
})
