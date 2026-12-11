import { prisma } from "@/lib/db"
import { receiptExportDescription } from "@/lib/receipt-export"
import { rematchStatement } from "@/models/statements"

export type AttachedReceiptFile = {
  /** SAP Description column value for this transaction. */
  description: string
  fileId: string
  filename: string
  mimetype: string
  postedOn: string | null
}

/**
 * Every file attached to a matched purchase on the given statements, in statement order.
 * Unmatched purchases are skipped. Multiple files on one receipt become multiple entries.
 */
export async function attachedReceiptFilesForStatements(
  userId: string,
  statementIds: string[]
): Promise<{
  employeeName: string
  month: string | null
  files: AttachedReceiptFile[]
} | null> {
  if (statementIds.length === 0) return null

  const files: AttachedReceiptFile[] = []
  let employeeName = "cardholder"
  let month: string | null = null
  const exportedTransactions = new Set<string>()
  let sawStatement = false

  for (const statementId of statementIds) {
    const statement = await rematchStatement(statementId, userId)
    if (!statement) continue
    sawStatement = true
    employeeName = statement.employee.name || employeeName

    const matchedIds = [
      ...new Set(
        statement.lines
          .filter((line) => line.kind === "purchase" && line.transactionId)
          .map((line) => line.transactionId as string)
      ),
    ]
    const transactions =
      matchedIds.length === 0
        ? []
        : await prisma.transaction.findMany({
            where: { userId, id: { in: matchedIds } },
            select: { id: true, name: true, description: true, files: true },
          })
    const byId = new Map(transactions.map((row) => [row.id, row]))

    for (const line of statement.lines) {
      if (line.kind !== "purchase" || !line.transactionId) continue
      if (exportedTransactions.has(line.transactionId)) continue
      exportedTransactions.add(line.transactionId)

      const transaction = byId.get(line.transactionId)
      if (!transaction) continue

      const postedOn = line.postedOn ? line.postedOn.toISOString().slice(0, 10) : null
      if (postedOn) {
        const period = postedOn.slice(0, 7)
        if (!month || period > month) month = period
      }

      const fileIds = Array.isArray(transaction.files) ? (transaction.files as string[]) : []
      if (fileIds.length === 0) continue

      const stored = await prisma.file.findMany({
        where: { userId, id: { in: fileIds } },
        select: { id: true, filename: true, mimetype: true, createdAt: true },
      })
      const order = new Map(fileIds.map((id, index) => [id, index]))
      stored.sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0))

      const description = receiptExportDescription(transaction)
      for (const file of stored) {
        files.push({
          description,
          fileId: file.id,
          filename: file.filename,
          mimetype: file.mimetype,
          postedOn,
        })
      }
    }
  }

  if (!sawStatement) return null
  return { employeeName, month, files }
}
