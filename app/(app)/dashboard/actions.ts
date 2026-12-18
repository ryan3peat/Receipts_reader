"use server"

import { getActor } from "@/lib/access"
import { parseNoReceipt } from "@/lib/no-receipt"
import { prisma } from "@/lib/db"
import { revalidatePath } from "next/cache"

export async function markNoReceiptAction(
  lineId: string,
  reason: string,
  note: string
): Promise<{ success: boolean; error?: string }> {
  const parsed = parseNoReceipt(reason, note)
  if (!parsed.ok) return { success: false, error: parsed.error }

  const actor = await getActor()
  const line = await prisma.cardStatementLine.findFirst({
    where: {
      id: lineId,
      statement: { userId: actor.companyUser.id, employeeId: actor.user.id },
    },
    select: { id: true, transactionId: true },
  })
  if (!line) return { success: false, error: "That transaction is not on your card." }
  if (line.transactionId) return { success: false, error: "This charge already has a receipt." }

  await prisma.cardStatementLine.update({
    where: { id: line.id },
    data: { noReceiptReason: parsed.reason, noReceiptNote: parsed.note, receiptPendingAt: null },
  })

  revalidatePath("/dashboard")
  revalidatePath("/sap")
  return { success: true }
}
