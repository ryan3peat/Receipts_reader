import { chargeNeedsReceipt, decideReceiptLink, noReceiptLabel } from "@/lib/no-receipt"
import {
  asDay,
  matchStatementLines,
  resolveVatCents,
  sapRowForNoReceipt,
  sapRowsForReceipts,
  sapRowsForStatement,
  type LineKind,
  type ParsedStatementLine,
  type SapReceipt,
  type SapRow,
  type StatementPurchase,
} from "@/lib/sap"
import { prisma } from "@/lib/db"
import { parseSplits } from "@/lib/gl-resolve"
import { readSplitMode, toSapLineItems } from "@/lib/line-items"
import {
  syncAllNonExportedTransactionStatuses,
  syncTransactionStatusesFromMatches,
} from "@/lib/sync-transaction-match-status"

const KINDS = new Set<LineKind>(["purchase", "payment", "fee", "refund"])

function dayOf(value: Date | null | undefined) {
  if (!value || Number.isNaN(value.getTime())) return null
  return value.toISOString().slice(0, 10)
}

export function toSapReceipt(transaction: {
  id: string
  issuedAt: Date | null
  total: number | null
  currencyCode?: string | null
  convertedTotal?: number | null
  extra: unknown
  items?: unknown
  merchant: string | null
  name: string | null
  description: string | null
  categoryCode: string | null
  projectCode: string | null
  departmentSplits?: unknown
}): SapReceipt {
  return {
    id: transaction.id,
    issuedOn: dayOf(transaction.issuedAt),
    totalCents: transaction.total,
    currencyCode: transaction.currencyCode ?? null,
    convertedTotalCents: transaction.convertedTotal ?? null,
    vatCents: resolveVatCents(transaction.total, transaction.extra),
    merchant: transaction.merchant,
    name: transaction.name,
    description: transaction.description,
    categoryCode: transaction.categoryCode,
    projectCode: transaction.projectCode,
    departments: parseSplits(transaction.departmentSplits),
    items: toSapLineItems(transaction.items),
    splitMode: readSplitMode(transaction.extra),
  }
}

/**
 * Receipts for matching a cardholder's statement: owned by them, or saved from a file they uploaded
 * (Accounts may have stamped themselves as submitter when reviewing).
 */
export async function receiptsForEmployee(userId: string, employeeId: string) {
  const uploadedFiles = await prisma.file.findMany({
    where: { userId, submittedById: employeeId },
    select: { id: true },
  })
  const fileIds = uploadedFiles.map((file) => file.id)
  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      OR: [
        { submittedById: employeeId },
        ...(fileIds.length > 0 ? fileIds.map((id) => ({ files: { array_contains: [id] } })) : []),
      ],
    },
    orderBy: { issuedAt: "asc" },
  })
  const seen = new Set<string>()
  return rows.flatMap((row) => {
    if (seen.has(row.id)) return []
    seen.add(row.id)
    return [toSapReceipt(row)]
  })
}

/**
 * Receipts that can be matched to a cardholder's statement: their own, plus receipts entered by Accounts
 * (or left unassigned) that no other cardholder's statement has claimed yet.
 */
export async function matchableReceiptsForEmployee(userId: string, employeeId: string) {
  const [own, shared] = await Promise.all([
    receiptsForEmployee(userId, employeeId),
    prisma.transaction.findMany({
      where: {
        userId,
        AND: [
          { OR: [{ submittedById: null }, { submittedBy: { role: "accounts" } }] },
          { statementLines: { none: { statement: { employeeId: { not: employeeId } } } } },
        ],
      },
      orderBy: { issuedAt: "asc" },
    }),
  ])
  const seen = new Set(own.map((receipt) => receipt.id))
  return [...own, ...shared.filter((row) => !seen.has(row.id)).map(toSapReceipt)]
}

export async function sapCatalog(userId: string, employee: { id: string; employeeCode: string | null }) {
  const [categories, projects, memberships] = await Promise.all([
    prisma.category.findMany({ where: { userId }, select: { code: true, name: true } }),
    prisma.project.findMany({ where: { userId }, select: { code: true, name: true } }),
    prisma.userDepartment.findMany({
      where: { userId: employee.id },
      select: { isDefault: true, department: { select: { code: true } } },
    }),
  ])
  const home = memberships.find((membership) => membership.isDefault) ?? memberships[0]
  return {
    categories: new Map(categories.map((category) => [category.code, category.name])),
    projects: new Map(projects.map((project) => [project.code, project.name])),
    dimension: employee.employeeCode || "",
    // Cardholders already store the Essential Flavours code. SAP posts it as-is.
    efi: undefined,
    defaultDepartment: home?.department.code ?? null,
  }
}

export async function rowsForEmployeeReceipts(userId: string, employeeId: string, employeeCode: string): Promise<SapRow[]> {
  const [receipts, catalog] = await Promise.all([
    receiptsForEmployee(userId, employeeId),
    sapCatalog(userId, { id: employeeId, employeeCode }),
  ])
  return sapRowsForReceipts(receipts, catalog)
}

function purchasesFromLines(
  lines: { id: string; postedOn: Date | null; narrative: string; amount: number; kind: string }[]
): StatementPurchase[] {
  return lines.map((line) => ({
    id: line.id,
    postedOn: dayOf(line.postedOn),
    narrative: line.narrative,
    amountCents: line.amount,
    kind: KINDS.has(line.kind as LineKind) ? (line.kind as LineKind) : "purchase",
  }))
}

export async function saveCardStatement(input: {
  userId: string
  employeeId: string
  fileId: string
  filename: string
  accountName: string
  accountNumber: string
  periodLabel: string
  lines: Array<ParsedStatementLine & { transactionId: string | null }>
}) {
  return prisma.$transaction(async (tx) => {
    // Uploading the same card and period again replaces the earlier copy instead of doubling the lines.
    if (input.accountNumber && input.periodLabel) {
      await tx.cardStatement.deleteMany({
        where: {
          userId: input.userId,
          employeeId: input.employeeId,
          accountNumber: input.accountNumber,
          periodLabel: input.periodLabel,
        },
      })
    }
    return tx.cardStatement.create({
      data: {
        userId: input.userId,
        employeeId: input.employeeId,
        fileId: input.fileId,
        filename: input.filename,
        accountName: input.accountName,
        accountNumber: input.accountNumber,
        periodLabel: input.periodLabel,
        lines: {
          createMany: {
            data: input.lines.map((line) => ({
              postedOn: line.postedOn ? new Date(`${line.postedOn}T00:00:00.000Z`) : null,
              narrative: line.narrative,
              amount: line.amountCents,
              kind: line.kind,
              transactionId: line.transactionId,
            })),
          },
        },
      },
    })
  })
}

export async function rematchStatement(statementId: string, userId: string) {
  const statement = await prisma.cardStatement.findFirst({
    where: { id: statementId, userId },
    include: { lines: true },
  })
  if (!statement) return null
  const receipts = await matchableReceiptsForEmployee(userId, statement.employeeId)
  const purchases = purchasesFromLines(statement.lines)
  const matches = matchStatementLines(purchases, receipts)
  const assignedIds = [...new Set(matches.flatMap((match) => (match.receipt ? [match.receipt.id] : [])))]
  const saved = assignedIds.length
    ? await prisma.transaction.findMany({
        where: { userId, id: { in: assignedIds } },
        select: { id: true, updatedAt: true, extra: true },
      })
    : []
  const savedById = new Map(saved.map((row) => [row.id, row]))
  const lineById = new Map(statement.lines.map((line) => [line.id, line]))
  // Only the lines whose receipt changed are written, so opening a page does not rewrite a whole statement.
  const changed = matches.flatMap((match) => {
    const existing = lineById.get(match.line.id)
    if (!existing) return []
    const matchedTransactionId = match.line.kind === "purchase" ? match.receipt?.id ?? null : null
    const decision = decideReceiptLink({
      kind: match.line.kind,
      matchedTransactionId,
      current: {
        noReceiptReason: existing.noReceiptReason,
        noReceiptNote: existing.noReceiptNote,
        receiptPendingAt: existing.receiptPendingAt,
      },
      matched: matchedTransactionId ? savedById.get(matchedTransactionId) ?? null : null,
    })
    const same =
      (existing.transactionId ?? null) === decision.transactionId &&
      (existing.noReceiptReason ?? null) === decision.noReceiptReason &&
      (existing.noReceiptNote ?? null) === (decision.noReceiptNote ?? null) &&
      (existing.receiptPendingAt?.getTime() ?? null) === (decision.receiptPendingAt?.getTime() ?? null)
    return same ? [] : [{ id: existing.id, ...decision }]
  })
  if (changed.length > 0) {
    await prisma.$transaction(
      changed.map((line) =>
        prisma.cardStatementLine.update({
          where: { id: line.id },
          data: {
            transactionId: line.transactionId,
            noReceiptReason: line.noReceiptReason,
            noReceiptNote: line.noReceiptNote,
            receiptPendingAt: line.receiptPendingAt,
          },
        })
      )
    )
  }
  return prisma.cardStatement.findFirst({
    where: { id: statementId, userId },
    include: {
      lines: { orderBy: { postedOn: "asc" } },
      employee: { select: { id: true, name: true, email: true, employeeCode: true, cardNumber: true } },
    },
  })
}

/** Rematch every statement for a cardholder after a receipt is saved or edited. */
export async function rematchStatementsForEmployee(userId: string, employeeId: string) {
  const statements = await prisma.cardStatement.findMany({
    where: { userId, employeeId },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  })
  for (const statement of statements) {
    await rematchStatement(statement.id, userId)
  }
  const receipts = await matchableReceiptsForEmployee(userId, employeeId)
  await syncTransactionStatusesFromMatches(
    userId,
    receipts.map((receipt) => receipt.id)
  )
  return statements.length
}

/** Rematch every statement, for receipts entered by Accounts that could belong to any cardholder. */
export async function rematchAllStatements(userId: string) {
  const statements = await prisma.cardStatement.findMany({
    where: { userId },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  })
  for (const statement of statements) {
    await rematchStatement(statement.id, userId)
  }
  // Existing Reviewed rows and post-save Submitted rows land on Matched or To Review here.
  await syncAllNonExportedTransactionStatuses(userId)
  return statements.length
}

export async function rowsForStatement(statementId: string, userId: string) {
  const statement = await rematchStatement(statementId, userId)
  if (!statement) return null
  const receipts = await matchableReceiptsForEmployee(userId, statement.employeeId)
  const byId = new Map(receipts.map((receipt) => [receipt.id, receipt]))
  const catalog = await sapCatalog(userId, { id: statement.employeeId, employeeCode: statement.employee.employeeCode })
  const rows = statement.lines.flatMap((line) => {
    const purchase = purchasesFromLines([line])[0]
    if (purchase.kind !== "purchase") return []
    if (line.noReceiptReason && !line.receiptPendingAt) {
      return [sapRowForNoReceipt(purchase, noReceiptLabel(line.noReceiptReason), line.noReceiptNote, catalog.dimension)]
    }
    const receipt = line.transactionId ? byId.get(line.transactionId) : null
    return sapRowsForStatement([purchase], receipt ? [receipt] : [], catalog)
  })
  const bankLines: ParsedStatementLine[] = statement.lines.map((line) => ({
    postedOn: asDay(line.postedOn),
    narrative: line.narrative,
    amountCents: line.amount,
    kind: KINDS.has(line.kind as LineKind) ? (line.kind as LineKind) : "purchase",
  }))
  return { rows, bankLines, statement }
}

export async function listStatements(userId: string) {
  return prisma.cardStatement.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: {
      employee: { select: { id: true, name: true, email: true } },
      lines: { select: { id: true, kind: true, transactionId: true, narrative: true, amount: true, postedOn: true } },
    },
  })
}

// The purchases on a person's latest statement that still have no receipt.
// A lost card and its replacement arrive in the same upload as two statements, so both are included.
export async function latestMissingForEmployee(userId: string, employeeId: string) {
  const latest = await prisma.cardStatement.findFirst({
    where: { userId, employeeId },
    orderBy: { createdAt: "desc" },
  })
  if (!latest) return { periodLabel: null, lines: [] }
  const sameUpload = latest.fileId
    ? await prisma.cardStatement.findMany({
        where: { userId, employeeId, fileId: latest.fileId },
        select: { id: true },
      })
    : [{ id: latest.id }]
  // One upload can hold several cards. Each statement only writes its own lines, so they can be matched together.
  const matched = await Promise.all(sameUpload.map((statement) => rematchStatement(statement.id, userId)))
  const lines = matched
    .flatMap((statement) => statement?.lines ?? [])
    .filter((line) => chargeNeedsReceipt(line))
    .sort((left, right) => (left.postedOn?.getTime() ?? 0) - (right.postedOn?.getTime() ?? 0))
  return { periodLabel: latest.periodLabel, lines }
}
