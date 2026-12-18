import { describe, expect, it } from "vitest"
import { gstAmountKeepingTotal, totalAfterManualGst } from "@/lib/gst-total"

describe("gstAmountKeepingTotal", () => {
  it("keeps the total and replaces the GST amount", () => {
    expect(gstAmountKeepingTotal({ total: 110, vat: "10.00", vat_rate: "10" }, "15")).toEqual({
      total: 110,
      vat: "15",
      vat_rate: "10",
    })
  })

  it("clears the rate when GST is set to zero so net becomes the total", () => {
    expect(gstAmountKeepingTotal({ total: 110, vat: "10.00", vat_rate: "10" }, "0")).toEqual({
      total: 110,
      vat: "0",
      vat_rate: "0",
    })
  })

  it("clears the rate when the GST field is emptied", () => {
    expect(gstAmountKeepingTotal({ total: 110, vat: "10.00", vat_rate: "10" }, "")).toEqual({
      total: 110,
      vat: "",
      vat_rate: "0",
    })
  })
})

describe("totalAfterManualGst", () => {
  it("keeps net fixed and sets total to net plus the typed GST", () => {
    // $110 total, $10 GST => $100 net. Typing $15 GST should yield $115 total.
    expect(totalAfterManualGst(110, "10.00", "10", "15")).toBe(115)
  })

  it("derives net from the 10 percent rate when no GST amount was stored yet", () => {
    expect(totalAfterManualGst(110, "", "10", "12")).toBe(112)
  })

  it("handles clearing GST back to zero", () => {
    expect(totalAfterManualGst(110, "10", "10", "0")).toBe(100)
  })
})
