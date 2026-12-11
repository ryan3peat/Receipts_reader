import { getActor } from "@/lib/access"
import { getCurrentUser } from "@/lib/auth"
import { readStoredFile } from "@/lib/file-bytes"
import {
  receiptBytesToPdf,
  receiptExportBaseName,
  receiptExportZipName,
  uniqueReceiptPdfNames,
} from "@/lib/receipt-export"
import { getFileById } from "@/models/files"
import { attachedReceiptFilesForStatements } from "@/models/receipt-export"
import JSZip from "jszip"
import { NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  const actor = await getActor()
  if (actor.effectiveRole !== "accounts") return new NextResponse("Forbidden", { status: 403 })

  const ids = (request.nextUrl.searchParams.get("ids") || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
  if (ids.length === 0) return new NextResponse("Choose a statement", { status: 400 })

  const user = await getCurrentUser()
  const gathered = await attachedReceiptFilesForStatements(user.id, ids)
  if (!gathered) return new NextResponse("Not found", { status: 404 })
  if (gathered.files.length === 0) {
    return new NextResponse("No receipts are attached to this statement yet", { status: 400 })
  }

  const monthParam = request.nextUrl.searchParams.get("month")
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : gathered.month

  const converted: { description: string; pdf: Buffer }[] = []
  for (const entry of gathered.files) {
    const file = await getFileById(entry.fileId, user.id)
    if (!file) continue
    const bytes = await readStoredFile(user, file)
    if (!bytes) continue
    const pdf = await receiptBytesToPdf(bytes, entry.mimetype || file.mimetype, entry.filename || file.filename)
    if (!pdf) {
      console.warn(`Skipping non-convertible receipt file: ${entry.filename} (${entry.mimetype})`)
      continue
    }
    converted.push({ description: entry.description, pdf })
  }

  if (converted.length === 0) {
    return new NextResponse("None of the attached receipts could be converted to PDF", { status: 400 })
  }

  const pdfNames = uniqueReceiptPdfNames(converted.map((entry) => receiptExportBaseName(entry.description)))
  const zip = new JSZip()
  for (let index = 0; index < converted.length; index++) {
    zip.file(pdfNames[index], converted[index].pdf)
  }

  const zipContent = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  })

  const filename = receiptExportZipName(gathered.employeeName, month)
  return new NextResponse(Buffer.from(zipContent), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
    },
  })
}
