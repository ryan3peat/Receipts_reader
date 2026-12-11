import { listMembers } from "@/lib/access"
import { prisma } from "@/lib/db"
import { summarizeEmployees } from "@/lib/employee-summary"
import type { Prisma } from "@/prisma/client"
import { getFields } from "./fields"

export type EmployeePeriod = { dateFrom?: string; dateTo?: string }

// Callers must check the accounts role first: this reads every employee's records.
export async function getEmployeeSummaries(userId: string, period: EmployeePeriod = {}) {
  const where: Prisma.TransactionWhereInput = { userId }
  // Same day bounds as the transactions list, so the counts match after drilling down.
  if (period.dateFrom || period.dateTo) {
    where.issuedAt = {
      gte: period.dateFrom ? new Date(`${period.dateFrom}T00:00:00.000Z`) : undefined,
      lte: period.dateTo ? new Date(`${period.dateTo}T23:59:59.999Z`) : undefined,
    }
  }

  const [members, rows, pendingFiles, fields] = await Promise.all([
    listMembers(),
    // The text read from each receipt is by far the largest column, and the summary rarely needs it.
    prisma.transaction.findMany({ where, omit: { text: true } }),
    prisma.file.findMany({
      where: { userId, isReviewed: false },
      select: { submittedById: true, createdAt: true },
    }),
    getFields(userId),
  ])

  // Only when Extracted Text has been made a required field does the incomplete count depend on it.
  const needsText = fields.some((field) => field.code === "text" && field.isRequired && !field.isExtra)
  const texts = needsText ? await prisma.transaction.findMany({ where, select: { id: true, text: true } }) : []
  const textById = new Map(texts.map((row) => [row.id, row.text]))
  const transactions = rows.map((row) => ({ ...row, text: textById.get(row.id) ?? null }))

  return summarizeEmployees(members, transactions, pendingFiles, fields)
}
