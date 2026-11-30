import { getDirectorySize, getUserUploadsDirectory, safePathJoin, unsortedFilePath, writeBytesIfPossible } from "@/lib/files"
import { receiptFilename } from "@/lib/multi-receipt"
import { createFile, deleteFile, readFileBytes } from "@/models/files"
import { updateUser } from "@/models/users"
import { File, User } from "@/prisma/client"
import { randomUUID } from "crypto"
import { readFile } from "fs/promises"

/**
 * Turns one file that shows several receipts into one unsorted entry per receipt, each filled in from the
 * details the model found for it. Every entry keeps the original uploader. The original is removed only
 * after all the new entries exist, and a failure part way leaves nothing behind.
 */
export async function splitFileIntoReceipts(user: User, file: File, receipts: Record<string, unknown>[]) {
  const uploads = getUserUploadsDirectory(user)
  const content = (await readFileBytes(file.id)) ?? (await readFile(safePathJoin(uploads, file.path)))

  const created: string[] = []
  try {
    for (const [index, receipt] of receipts.entries()) {
      const id = randomUUID()
      const filename = receiptFilename(file.filename, index)
      const relativePath = unsortedFilePath(id, filename)
      await writeBytesIfPossible(safePathJoin(uploads, relativePath), content)
      await createFile(user.id, {
        id,
        filename,
        path: relativePath,
        mimetype: file.mimetype,
        metadata: file.metadata,
        content,
        isSplitted: true,
        cachedParseResult: receipt,
        submittedById: file.submittedById,
      })
      created.push(id)
    }
  } catch (error) {
    for (const id of created) await deleteFile(id, user.id)
    throw error
  }

  await deleteFile(file.id, user.id)

  try {
    await updateUser(user.id, { storageUsed: await getDirectorySize(uploads) })
  } catch (error) {
    // Storage figures can be read later. The receipts are already split.
    console.error("Failed to update storage after splitting receipts:", error)
  }
  return receipts.length
}
