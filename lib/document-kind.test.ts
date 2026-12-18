import { describe, expect, it } from "vitest"
import { documentKindLabel, normalizeDocumentKind } from "@/lib/document-kind"

describe("normalizeDocumentKind", () => {
  it("keeps the document kinds, including no receipt", () => {
    expect(normalizeDocumentKind("invoice")).toBe("invoice")
    expect(normalizeDocumentKind("Receipt")).toBe("receipt")
    expect(normalizeDocumentKind("payment_confirmation")).toBe("payment_confirmation")
    expect(normalizeDocumentKind("Payment confirmation")).toBe("payment_confirmation")
    expect(normalizeDocumentKind("no_receipt")).toBe("no_receipt")
    expect(normalizeDocumentKind("No receipt")).toBe("no_receipt")
  })

  it("drops anything else", () => {
    expect(normalizeDocumentKind("quote")).toBeNull()
    expect(normalizeDocumentKind("")).toBeNull()
    expect(normalizeDocumentKind(null)).toBeNull()
  })

  it("labels them for the tag", () => {
    expect(documentKindLabel("invoice")).toBe("Invoice")
    expect(documentKindLabel("payment_confirmation")).toBe("Payment confirmation")
    expect(documentKindLabel("no_receipt")).toBe("No receipt")
  })
})
