import { describe, expect, it } from "vitest"
import { invoiceNumberOf, normalizeInvoiceNumber } from "./invoice-number"

describe("normalizeInvoiceNumber", () => {
  it("treats punctuation and case as the same number", () => {
    expect(normalizeInvoiceNumber("INV-100")).toBe("INV100")
    expect(normalizeInvoiceNumber("inv 100")).toBe("INV100")
    expect(normalizeInvoiceNumber("INV/100")).toBe("INV100")
  })

  it("ignores blanks and placeholders", () => {
    expect(normalizeInvoiceNumber("")).toBeNull()
    expect(normalizeInvoiceNumber("  ")).toBeNull()
    expect(normalizeInvoiceNumber("N/A")).toBeNull()
    expect(normalizeInvoiceNumber("none")).toBeNull()
    expect(normalizeInvoiceNumber(null)).toBeNull()
  })

  it("ignores a number too short to identify a document", () => {
    expect(normalizeInvoiceNumber("1")).toBeNull()
    expect(normalizeInvoiceNumber("AB")).toBeNull()
  })
})

describe("invoiceNumberOf", () => {
  it("reads the number from the form or from saved extra fields", () => {
    expect(invoiceNumberOf({ invoiceNumber: " INV-9 " })).toBe("INV-9")
    expect(invoiceNumberOf({ extra: { invoiceNumber: " 4401 " } })).toBe("4401")
    expect(invoiceNumberOf({ extra: {} })).toBe("")
  })
})
