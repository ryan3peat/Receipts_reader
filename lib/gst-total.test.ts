import { describe, expect, it } from "vitest"
import { totalAfterManualGst } from "@/lib/gst-total"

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
