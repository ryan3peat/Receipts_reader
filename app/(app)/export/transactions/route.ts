import { listMembers, requireAccounts } from "@/lib/access"
import { netAmountAfterGstCents } from "@/lib/sap"
import { getCurrentUser } from "@/lib/auth"
import {
  getTransactionExportFileName,
  getTransactionExportFilePath,
  getTransactionExportRelativeFolder,
} from "@/lib/files"
import { EXPORT_AND_IMPORT_FIELD_MAP, ExportFields, ExportFilters } from "@/models/export_and_import"
import { OWNER_FIELD_CODES } from "@/models/defaults-data"
import { getFields } from "@/models/fields"
import { readStoredFile } from "@/lib/file-bytes"
import { prisma } from "@/lib/db"
import { updateProgress } from "@/models/progress"
import { getTransactions } from "@/models/transactions"
import { format } from "@fast-csv/format"
import JSZip from "jszip"
import { NextResponse } from "next/server"
import { Readable } from "stream"

const TRANSACTIONS_CHUNK_SIZE = 300
const FILES_CHUNK_SIZE = 50
const PROGRESS_UPDATE_INTERVAL_MS = 1000
const EXPORT_FILE_PATH_SEPARATOR = ";"

function fileIdsForTransaction(transaction: { files: unknown }): string[] {
  return Array.isArray(transaction.files) ? transaction.files.filter((id): id is string => typeof id === "string") : []
}

export async function GET(request: Request) {
  const gate = await requireAccounts()
  if (!gate.ok) return NextResponse.json({ success: false, error: gate.error }, { status: 403 })
  const url = new URL(request.url)
  const filters = Object.fromEntries(url.searchParams.entries()) as ExportFilters
  const fields = (url.searchParams.get("fields")?.split(",") ?? []) as ExportFields
  const includeAttachments = url.searchParams.get("includeAttachments") === "true"
  const progressId = url.searchParams.get("progressId")

  const user = await getCurrentUser()
  const members = await listMembers()
  const submitterNames = new Map(members.map((member) => [member.id, member.name || member.email]))
  const { transactions } = await getTransactions(user.id, filters)
  const existingFields = await getFields(user.id)

  try {
    // The owner columns are always exported last, so they are never picked as ordinary fields.
    const fieldKeys = fields.filter(
      (field) => !OWNER_FIELD_CODES.has(field) && existingFields.some((f) => f.code === field)
    )
    const includeFilePaths = includeAttachments && fieldKeys.includes("files")
    const exportKeys = [...fieldKeys, "ccUser", "submittedBy"]

    // Load every attached file once up front instead of querying per transaction three times.
    const allFileIds = [
      ...new Set(transactions.flatMap((transaction) => fileIdsForTransaction(transaction))),
    ]
    const filesById = new Map(
      allFileIds.length === 0
        ? []
        : (
            await prisma.file.findMany({
              where: { userId: user.id, id: { in: allFileIds } },
            })
          ).map((file) => [file.id, file] as const)
    )

    if (progressId) {
      await updateProgress(user.id, progressId, {
        total: includeAttachments ? Math.max(allFileIds.length, 1) : Math.max(transactions.length, 1),
        current: 0,
      })
    }

    const csvStream = format({ headers: exportKeys, writeBOM: true, writeHeaders: false })
    const headers = fieldKeys.map((field) => existingFields.find((f) => f.code === field)?.name ?? "UNKNOWN")
    headers.push("CC User", "Submitted by")
    csvStream.write(headers)

    let lastProgressUpdate = Date.now()
    for (let i = 0; i < transactions.length; i += TRANSACTIONS_CHUNK_SIZE) {
      const chunk = transactions.slice(i, i + TRANSACTIONS_CHUNK_SIZE)

      for (const [offset, transaction] of chunk.entries()) {
        const row: Record<string, unknown> = {}
        const transactionFileIds = fileIdsForTransaction(transaction)
        const transactionFiles = transactionFileIds
          .map((id) => filesById.get(id))
          .filter((file): file is NonNullable<typeof file> => Boolean(file))

        for (const field of existingFields) {
          if (OWNER_FIELD_CODES.has(field.code)) continue
          if (field.code === "files") {
            if (includeFilePaths) {
              row.files = transactionFiles
                .map((file) => getTransactionExportFilePath(transaction, file, transactionFiles.length))
                .join(EXPORT_FILE_PATH_SEPARATOR)
            } else if (fieldKeys.includes("files")) {
              row.files = String(transactionFiles.length)
            } else {
              row.files = ""
            }
            continue
          }

          let value
          if (field.code === "netAmountAfterGst") {
            value = netAmountAfterGstCents(transaction.total, transaction.extra)
          } else if (field.code === "uploadedAt") {
            value = transaction.createdAt
          } else if (field.isExtra) {
            value = transaction.extra?.[field.code as keyof typeof transaction.extra] ?? ""
          } else {
            value = transaction[field.code as keyof typeof transaction] ?? ""
          }

          const exportFieldSettings = EXPORT_AND_IMPORT_FIELD_MAP[field.code]
          if (exportFieldSettings && exportFieldSettings.export) {
            row[field.code] = await exportFieldSettings.export(user.id, value)
          } else {
            row[field.code] = value
          }
        }
        row.ccUser = submitterNames.get(transaction.ccUserId || "") || ""
        row.submittedBy = submitterNames.get(transaction.submittedById || "") || ""
        csvStream.write(row)

        if (!includeAttachments && progressId) {
          const current = i + offset + 1
          const now = Date.now()
          if (now - lastProgressUpdate >= PROGRESS_UPDATE_INTERVAL_MS || current === transactions.length) {
            await updateProgress(user.id, progressId, { current })
            lastProgressUpdate = now
          }
        }
      }
    }
    csvStream.end()

    if (!includeAttachments) {
      if (progressId) {
        await updateProgress(user.id, progressId, {
          current: Math.max(transactions.length, 1),
          total: Math.max(transactions.length, 1),
        })
      }
      const stream = Readable.from(csvStream)
      return new NextResponse(stream as unknown as BodyInit, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="transactions.csv"`,
        },
      })
    }

    const zip = new JSZip()
    const csvContent = await new Promise<string>((resolve) => {
      let content = ""
      csvStream.on("data", (chunk) => {
        content += chunk
      })
      csvStream.on("end", () => resolve(content))
    })
    zip.file("transactions.csv", csvContent)

    const filesFolder = zip.folder("files")
    if (!filesFolder) {
      throw new Error("Failed to create zip folder")
    }

    let totalFilesProcessed = 0
    const totalFilesToProcess = allFileIds.length
    lastProgressUpdate = Date.now()

    for (let i = 0; i < transactions.length; i += FILES_CHUNK_SIZE) {
      const chunk = transactions.slice(i, i + FILES_CHUNK_SIZE)

      for (const transaction of chunk) {
        const transactionFileIds = fileIdsForTransaction(transaction)
        const transactionFiles = transactionFileIds
          .map((id) => filesById.get(id))
          .filter((file): file is NonNullable<typeof file> => Boolean(file))
        if (transactionFiles.length === 0) continue

        const transactionFolder = filesFolder.folder(
          getTransactionExportRelativeFolder(transaction, transactionFiles.length)
        )
        if (!transactionFolder) continue

        for (const file of transactionFiles) {
          const fileData = await readStoredFile(user, file)
          if (!fileData) continue

          totalFilesProcessed += 1
          transactionFolder.file(getTransactionExportFileName(transaction, file), fileData)

          const now = Date.now()
          if (progressId && (now - lastProgressUpdate >= PROGRESS_UPDATE_INTERVAL_MS || totalFilesProcessed === totalFilesToProcess)) {
            await updateProgress(user.id, progressId, { current: totalFilesProcessed })
            lastProgressUpdate = now
          }
        }
      }
    }

    if (progressId) {
      await updateProgress(user.id, progressId, {
        current: Math.max(totalFilesToProcess, 1),
        total: Math.max(totalFilesToProcess, 1),
      })
    }

    // Receipts are usually already compressed; STORE is much faster than DEFLATE.
    const zipContent = await zip.generateAsync({
      type: "uint8array",
      compression: "STORE",
    })

    return new NextResponse(zipContent as BodyInit, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="transactions.zip"`,
      },
    })
  } catch (error) {
    console.error("Error exporting transactions:", error)
    return new NextResponse("Internal Server Error", { status: 500 })
  }
}
