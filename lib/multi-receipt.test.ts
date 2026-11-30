import { describe, expect, it } from "vitest"
import { fieldsToJsonSchema } from "@/ai/schema"
import { receiptFilename, receiptsInOutput } from "@/lib/multi-receipt"
import type { Field } from "@/prisma/client"

describe("receiptsInOutput", () => {
  it("is empty for a normal single receipt", () => {
    expect(receiptsInOutput({ name: "Lunch", total: 1200, items: [{ name: "a" }, { name: "b" }] })).toEqual([])
    expect(receiptsInOutput({ receipts: [] })).toEqual([])
  })

  it("does not count one receipt listed on its own", () => {
    expect(receiptsInOutput({ receipts: [{ merchant: "Cafe", total: 500 }] })).toEqual([])
  })

  it("returns every receipt when there is more than one", () => {
    const receipts = [
      { merchant: "Cafe", total: 500 },
      { merchant: "Taxi", total: 2300 },
    ]
    expect(receiptsInOutput({ receipts })).toEqual(receipts)
  })

  it("ignores entries with nothing filled in", () => {
    const filled = { merchant: "Cafe", total: 500 }
    expect(receiptsInOutput({ receipts: [filled, { merchant: "", total: 0 }, null, "x"] })).toEqual([])
    expect(
      receiptsInOutput({ receipts: [filled, { merchant: "", total: 0 }, { merchant: "Taxi" }] })
    ).toEqual([filled, { merchant: "Taxi" }])
  })

  it("copes with output that is not an object or has no list", () => {
    expect(receiptsInOutput(null)).toEqual([])
    expect(receiptsInOutput("text")).toEqual([])
    expect(receiptsInOutput({ receipts: "many" })).toEqual([])
  })
})

describe("receiptFilename", () => {
  it("numbers each receipt from one and keeps the extension", () => {
    expect(receiptFilename("receipts.jpg", 0)).toBe("receipts-receipt-1.jpg")
    expect(receiptFilename("scan.final.png", 2)).toBe("scan.final-receipt-3.png")
  })

  it("works without an extension", () => {
    expect(receiptFilename("receipts", 1)).toBe("receipts-receipt-2")
  })
})

describe("fieldsToJsonSchema receipts", () => {
  const fields = [
    { code: "name", type: "string", llm_prompt: "Name of the receipt" },
    { code: "total", type: "number", llm_prompt: "Total" },
  ] as unknown as Field[]

  it("asks for a list of receipts with the same fields as the receipt itself", () => {
    const schema = fieldsToJsonSchema(fields) as {
      required: string[]
      properties: Record<string, { items?: { properties: Record<string, unknown> } }>
    }
    expect(schema.required).toContain("receipts")
    expect(Object.keys(schema.properties.receipts.items?.properties ?? {})).toEqual(["name", "total"])
  })
})
