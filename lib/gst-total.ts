import { netAmountAfterGstCents } from "@/lib/sap"

/**
 * Unsorted form: the receipt total stays put when GST is typed.
 * Typing zero clears the 10% rate so the net amount becomes the whole total.
 * A positive amount replaces the stored GST and leaves the rate alone.
 */
export function gstAmountKeepingTotal<T extends { vat_rate?: unknown }>(prev: T, nextVat: string): T {
  const amount = Number(nextVat)
  const cleared = nextVat.trim() === "" || (Number.isFinite(amount) && amount === 0)
  return {
    ...prev,
    vat: nextVat,
    ...(cleared ? { vat_rate: "0" } : {}),
  }
}

/**
 * When GST is typed by hand, keep the current net and set Total = Net + GST.
 * Net is whatever the form was already showing (total minus the previous GST).
 */
export function totalAfterManualGst(
  totalDollars: number | string | null | undefined,
  previousVat: number | string | null | undefined,
  previousVatRate: number | string | null | undefined,
  nextVat: number | string | null | undefined
): number {
  const totalCents = Math.round((Number(totalDollars) || 0) * 100)
  const netCents = netAmountAfterGstCents(totalCents, {
    vat: previousVat == null || previousVat === "" ? undefined : String(previousVat),
    vat_rate: previousVatRate == null || previousVatRate === "" ? undefined : String(previousVatRate),
  })
  const vatCents = Math.round((Number(nextVat) || 0) * 100)
  return Math.round(netCents + vatCents) / 100
}
