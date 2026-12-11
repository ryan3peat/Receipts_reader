import { netAmountAfterGstCents } from "@/lib/sap"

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
