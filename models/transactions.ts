import { prisma } from "@/lib/db"
import type { DepartmentSplit } from "@/lib/gl-resolve"
import { normalizeDocumentKind } from "@/lib/document-kind"
import { normalizeInvoiceNumber } from "@/lib/invoice-number"
import { parseNoReceipt } from "@/lib/no-receipt"
import { COMPUTED_FIELD_CODES } from "@/models/defaults-data"
import {
  isTransactionStatus,
  type ManualTransactionStatus,
  type TransactionStatus,
} from "@/lib/transaction-status"
import { scopeTransactionWhere } from "@/lib/visibility"
import { Field, Prisma, Transaction, User } from "@/prisma/client"
import { cache } from "react"
import { getFields } from "./fields"
import { deleteFile } from "./files"

export type TransactionData = {
  name?: string | null
  description?: string | null
  merchant?: string | null
  total?: number | null
  currencyCode?: string | null
  convertedTotal?: number | null
  convertedCurrencyCode?: string | null
  type?: string | null
  items?: TransactionData[] | undefined
  note?: string | null
  files?: string[] | undefined
  extra?: Record<string, unknown>
  categoryCode?: string | null
  /** The GL choice the cardholder made (a GlField key). Null or undefined when it was not set. */
  glFieldKey?: string | null
  /** Departments the receipt is charged to. Null clears them. Undefined leaves them unchanged. */
  departmentSplits?: DepartmentSplit[] | null
  projectCode?: string | null
  issuedAt?: Date | string | null
  text?: string | null
  [key: string]: unknown
}

// glFieldKey and departmentSplits are written only through glColumns, never through the field spread.
function withoutGlColumns(standard: TransactionData) {
  const { glFieldKey: _glFieldKey, departmentSplits: _departmentSplits, ...plain } = standard
  return plain
}

// Only the columns the caller actually sent are written, so saving one form never clears another person's data.
function glColumns(data: TransactionData): {
  glFieldKey?: string | null
  departmentSplits?: Prisma.InputJsonValue | typeof Prisma.DbNull
} {
  const columns: {
    glFieldKey?: string | null
    departmentSplits?: Prisma.InputJsonValue | typeof Prisma.DbNull
  } = {}
  if (data.glFieldKey !== undefined) columns.glFieldKey = data.glFieldKey
  if (data.departmentSplits !== undefined) {
    columns.departmentSplits =
      data.departmentSplits === null ? Prisma.DbNull : (data.departmentSplits as unknown as Prisma.InputJsonValue)
  }
  return columns
}

export type TransactionFilters = {
  search?: string
  dateFrom?: string
  dateTo?: string
  ordering?: string
  categoryCode?: string
  projectCode?: string
  submittedById?: string
  status?: string
  type?: string
  page?: number
}

export type TransactionPagination = {
  limit: number
  offset: number
}

export const getTransactions = cache(
  async (
    userId: string,
    filters?: TransactionFilters,
    pagination?: TransactionPagination
  ): Promise<{
    transactions: Transaction[]
    total: number
  }> => {
    const where: Prisma.TransactionWhereInput = { userId }
    let orderBy: Prisma.TransactionOrderByWithRelationInput = { issuedAt: "desc" }

    if (filters) {
      if (filters.search) {
        where.OR = [
          { name: { contains: filters.search, mode: "insensitive" } },
          { merchant: { contains: filters.search, mode: "insensitive" } },
          { description: { contains: filters.search, mode: "insensitive" } },
          { note: { contains: filters.search, mode: "insensitive" } },
          { text: { contains: filters.search, mode: "insensitive" } },
        ]
      }

      if (filters.dateFrom || filters.dateTo) {
        where.issuedAt = {
          gte: filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00.000Z`) : undefined,
          lte: filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999Z`) : undefined,
        }
      }

      if (filters.categoryCode) {
        where.categoryCode = filters.categoryCode
      }

      if (filters.projectCode) {
        where.projectCode = filters.projectCode
      }

      if (filters.submittedById) {
        where.submittedById = filters.submittedById
      }

      if (filters.type) {
        where.type = filters.type
      }

      if (isTransactionStatus(filters.status)) {
        where.status = filters.status
      }

      if (filters.ordering) {
        const isDesc = filters.ordering.startsWith("-")
        const field = isDesc ? filters.ordering.slice(1) : filters.ordering
        // Upload Date is a computed column backed by createdAt.
        const orderField = field === "uploadedAt" ? "createdAt" : field
        orderBy = { [orderField]: isDesc ? "desc" : "asc" }
      }
    }

    await scopeTransactionWhere(where)

    if (pagination) {
      // Page list never needs OCR text, line items, or full user rows.
      const select = {
        id: true,
        userId: true,
        submittedById: true,
        ccUserId: true,
        name: true,
        description: true,
        merchant: true,
        total: true,
        currencyCode: true,
        convertedTotal: true,
        convertedCurrencyCode: true,
        type: true,
        status: true,
        note: true,
        files: true,
        extra: true,
        categoryCode: true,
        projectCode: true,
        issuedAt: true,
        createdAt: true,
        updatedAt: true,
        glFieldKey: true,
        departmentSplits: true,
        category: { select: { code: true, name: true, color: true } },
        project: { select: { code: true, name: true, color: true } },
        submittedBy: { select: { id: true, name: true, email: true } },
        ccUser: { select: { id: true, name: true, email: true } },
      } satisfies Prisma.TransactionSelect

      const [total, transactions] = await Promise.all([
        prisma.transaction.count({ where }),
        prisma.transaction.findMany({
          where,
          select,
          orderBy,
          take: pagination.limit,
          skip: pagination.offset,
        }),
      ])
      return { transactions: transactions as unknown as Transaction[], total }
    }

    // Full rows for export and other non-paginated callers.
    const transactions = await prisma.transaction.findMany({
      where,
      include: {
        category: true,
        project: true,
        submittedBy: { select: { id: true, name: true, email: true } },
        ccUser: { select: { id: true, name: true, email: true } },
      },
      orderBy,
    })
    return { transactions: transactions as unknown as Transaction[], total: transactions.length }
  }
)

export const getTransactionById = cache(async (id: string, userId: string): Promise<Transaction | null> => {
  const where: Prisma.TransactionWhereInput = { id, userId }
  await scopeTransactionWhere(where)
  return await prisma.transaction.findFirst({
    where,
    include: {
      category: true,
      project: true,
      submittedBy: true,
      ccUser: true,
    },
  })
})

export const getTransactionsByFileId = cache(async (fileId: string, userId: string): Promise<Transaction[]> => {
  const where: Prisma.TransactionWhereInput = { files: { array_contains: [fileId] }, userId }
  await scopeTransactionWhere(where)
  return await prisma.transaction.findMany({ where })
})

export type DuplicateMatch = {
  transaction: Transaction
  match: "invoice" | "details"
}

// Same invoice number wins over the date, amount, and merchant check. A document with no number still uses that check.
export const findDuplicateTransaction = async (
  userId: string,
  data: TransactionData
): Promise<DuplicateMatch | null> => {
  const invoiceNumber = normalizeInvoiceNumber(data.invoiceNumber)
  if (invoiceNumber) {
    const byInvoice = await prisma.transaction.findFirst({
      where: {
        userId,
        extra: { path: ["invoiceNumberKey"], equals: invoiceNumber },
      },
    })
    if (byInvoice) return { transaction: byInvoice, match: "invoice" }
  }

  const { standard } = await splitTransactionDataExtraFields(data, userId)
  const currencyCode = standard.currencyCode || "USD"

  if (standard.total && standard.merchant && standard.issuedAt) {
    const existingTransaction = await prisma.transaction.findFirst({
      where: {
        userId: userId,
        total: standard.total,
        merchant: standard.merchant,
        issuedAt: standard.issuedAt,
        currencyCode: currencyCode,
      },
    })

    if (existingTransaction) return { transaction: existingTransaction, match: "details" }
  }

  return null
}

async function ownedCode(userId: string, model: "category" | "project", value: unknown): Promise<string | null> {
  if (typeof value !== "string") return null
  const code = value.trim()
  if (!code || code === "-") return null
  const match = { userId, OR: [{ code }, { name: { equals: code, mode: "insensitive" as const } }] }
  const row =
    model === "category"
      ? await prisma.category.findFirst({ where: match })
      : await prisma.project.findFirst({ where: match })
  return row?.code ?? null
}

async function withOwnedRelations(userId: string, standard: TransactionData) {
  standard.categoryCode = await ownedCode(userId, "category", standard.categoryCode)
  standard.projectCode = await ownedCode(userId, "project", standard.projectCode)
  return standard
}

/** A cardholder's own submission is on their own card. Accounts entries stay empty until Accounts picks the CC user. */
async function defaultCcUserId(submittedById: string, actorUser: User): Promise<string | null> {
  const { roleOf } = await import("@/lib/access")
  const submitter =
    submittedById === actorUser.id ? actorUser : await prisma.user.findUnique({ where: { id: submittedById } })
  return submitter && roleOf(submitter) === "cardholder" ? submitter.id : null
}

export const createTransaction = async (
  userId: string,
  data: TransactionData,
  options?: { submittedById?: string | null; ccUserId?: string | null; status?: TransactionStatus }
): Promise<Transaction> => {
  const { standard, extra } = await splitTransactionDataExtraFields(data, userId)
  await withOwnedRelations(userId, standard)
  const { getActor } = await import("@/lib/access")
  const actor = await getActor()
  // Prefer the uploader when Accounts reviews someone else's receipt; otherwise the person saving it.
  const submittedById = options?.submittedById || actor.user.id
  const ccUserId =
    options?.ccUserId !== undefined ? options.ccUserId : await defaultCcUserId(submittedById, actor.user)
  const plain = withoutGlColumns(standard)

  const newTransaction = await prisma.transaction.create({
    data: {
      ...plain,
      extra: extra,
      items: data.items as Prisma.InputJsonValue,
      userId,
      submittedById,
      ccUserId,
      status: options?.status ?? "submitted",
      ...glColumns(data),
    },
  })

  return newTransaction
}

export const updateTransaction = async (
  id: string,
  userId: string,
  data: TransactionData,
  options?: { ccUserId?: string | null }
): Promise<Transaction> => {
  const existing = await getTransactionById(id, userId)
  if (!existing) {
    throw new Error("Transaction not found")
  }
  const { standard, extra } = await splitTransactionDataExtraFields(data, userId)
  await withOwnedRelations(userId, standard)

  return await prisma.transaction.update({
    where: { id },
    data: {
      ...withoutGlColumns(standard),
      extra: extra,
      items: data.items ? (data.items as Prisma.InputJsonValue) : [],
      ...glColumns(data),
      // Left alone unless the caller (Accounts) sent a choice, so a cardholder's save never clears it.
      ...(options?.ccUserId !== undefined ? { ccUserId: options.ccUserId } : {}),
    },
  })
}

export const updateTransactionFiles = async (id: string, userId: string, files: string[]): Promise<Transaction> => {
  const existing = await getTransactionById(id, userId)
  if (!existing) {
    throw new Error("Transaction not found")
  }
  return await prisma.transaction.update({
    where: { id },
    data: { files },
  })
}

export const deleteTransaction = async (id: string, userId: string): Promise<Transaction | undefined> => {
  const transaction = await getTransactionById(id, userId)

  if (transaction) {
    const files = Array.isArray(transaction.files) ? transaction.files : []

    for (const fileId of files as string[]) {
      if ((await getTransactionsByFileId(fileId, userId)).length <= 1) {
        await deleteFile(fileId, userId)
      }
    }

    return await prisma.transaction.delete({
      where: { id, userId },
    })
  }
}

export const bulkDeleteTransactions = async (ids: string[], userId: string) => {
  // Cardholders may only delete what they submitted, so resolve the allowed rows first.
  const where: Prisma.TransactionWhereInput = { id: { in: ids }, userId }
  await scopeTransactionWhere(where)
  const allowed = await prisma.transaction.findMany({ where, select: { id: true, files: true } })
  const allowedIds = allowed.map((transaction) => transaction.id)
  if (allowedIds.length === 0) return { count: 0 }

  const result = await prisma.transaction.deleteMany({
    where: { id: { in: allowedIds }, userId },
  })

  const fileIds = new Set(
    allowed.flatMap((transaction) => (Array.isArray(transaction.files) ? (transaction.files as string[]) : []))
  )
  for (const fileId of fileIds) {
    const stillUsed = await prisma.transaction.count({ where: { userId, files: { array_contains: [fileId] } } })
    if (stillUsed === 0) await deleteFile(fileId, userId)
  }

  return result
}

// Callers must check the accounts role first. Exported rows are left alone: only an export batch may change them.
export const bulkSetTransactionStatus = async (ids: string[], userId: string, status: ManualTransactionStatus) => {
  return await prisma.transaction.updateMany({
    where: { id: { in: ids }, userId, status: { not: "exported" } },
    data: { status },
  })
}

const splitTransactionDataExtraFields = async (
  data: TransactionData,
  userId: string
): Promise<{ standard: TransactionData; extra: Prisma.InputJsonValue }> => {
  const fields = await getFields(userId)
  const fieldMap = fields.reduce(
    (acc, field) => {
      acc[field.code] = field
      return acc
    },
    {} as Record<string, Field>
  )

  const standard: TransactionData = {}
  const extra: Record<string, unknown> = {}

  Object.entries(data).forEach(([key, value]) => {
    const fieldDef = fieldMap[key]
    if (fieldDef && !COMPUTED_FIELD_CODES.has(key)) {
      if (fieldDef.isExtra) {
        extra[key] = value
      } else {
        standard[key] = value
      }
    }
  })

  if (data.splitMode === "line_items" || data.splitMode === "percent") {
    extra.splitMode = data.splitMode
  }

  const invoiceNumber = normalizeInvoiceNumber(extra.invoiceNumber)
  if (invoiceNumber) extra.invoiceNumberKey = invoiceNumber

  if (normalizeDocumentKind(extra.documentKind ?? data.documentKind) === "no_receipt") {
    const marked = parseNoReceipt(data.noReceiptReason, data.noReceiptNote)
    if (marked.ok) {
      extra.noReceiptReason = marked.reason
      if (marked.note) extra.noReceiptNote = marked.note
    }
  }

  return { standard, extra: extra as Prisma.InputJsonValue }
}
