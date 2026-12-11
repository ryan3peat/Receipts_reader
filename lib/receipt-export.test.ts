import { describe, expect, it } from "vitest"
import { PDFDocument } from "pdf-lib"
import sharp from "sharp"
import {
  receiptBytesToPdf,
  receiptExportBaseName,
  receiptExportDescription,
  receiptExportZipName,
  uniqueReceiptPdfNames,
} from "./receipt-export"

describe("receiptExportDescription", () => {
  it("prefers name, then description, matching the SAP Description column", () => {
    expect(receiptExportDescription({ name: "Uber trip", description: "Ride" })).toBe("Uber trip")
    expect(receiptExportDescription({ name: null, description: "Ride" })).toBe("Ride")
    expect(receiptExportDescription({ name: "  ", description: " Ride " })).toBe("Ride")
    expect(receiptExportDescription({ name: null, description: null })).toBe("")
  })
})

describe("receiptExportBaseName", () => {
  it("strips illegal filename characters and caps at 50", () => {
    expect(receiptExportBaseName('Lunch / "Cafe" <Main>')).toBe("Lunch Cafe Main")
    expect(receiptExportBaseName("a".repeat(60)).length).toBe(50)
  })

  it("falls back to receipt when empty", () => {
    expect(receiptExportBaseName("")).toBe("receipt")
    expect(receiptExportBaseName("...")).toBe("receipt")
  })
})

describe("uniqueReceiptPdfNames", () => {
  it("adds numbered suffixes for duplicate base names", () => {
    expect(uniqueReceiptPdfNames(["Uber", "Uber", "Cafe"])).toEqual(["Uber.pdf", "Uber (2).pdf", "Cafe.pdf"])
  })

  it("treats names as case-insensitive for uniqueness", () => {
    expect(uniqueReceiptPdfNames(["Uber", "uber"])).toEqual(["Uber.pdf", "uber (2).pdf"])
  })
})

describe("receiptExportZipName", () => {
  it("builds a download name from person and month", () => {
    expect(receiptExportZipName("Luke Thomas", "2026-09")).toBe("Receipts Luke Thomas 2026-09.zip")
  })
})

describe("receiptBytesToPdf", () => {
  it("keeps an existing PDF", async () => {
    const source = await PDFDocument.create()
    source.addPage([200, 200])
    const bytes = Buffer.from(await source.save())
    const out = await receiptBytesToPdf(bytes, "application/pdf", "scan.pdf")
    expect(out).not.toBeNull()
    const loaded = await PDFDocument.load(out!)
    expect(loaded.getPageCount()).toBe(1)
  })

  it("wraps a PNG in a single-page PDF", async () => {
    const png = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer()
    const out = await receiptBytesToPdf(png, "image/png", "photo.png")
    expect(out).not.toBeNull()
    const loaded = await PDFDocument.load(out!)
    expect(loaded.getPageCount()).toBe(1)
  })

  it("returns null for unsupported office files", async () => {
    const out = await receiptBytesToPdf(Buffer.from("not a real doc"), "application/msword", "notes.doc")
    expect(out).toBeNull()
  })
})
