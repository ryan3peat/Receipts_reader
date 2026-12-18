"use server"

import { readableFormError, transactionFormSchema } from "@/forms/transactions"
import { noReceiptSaveError } from "@/lib/no-receipt"
import { getActor } from "@/lib/access"
import { ActionState } from "@/lib/actions"
import { glPatchFromForm } from "@/lib/gl-submission"
import { getCurrentUser } from "@/lib/auth"
import { missingRequiredFormFieldNames } from "@/lib/field-validation"
import { receiptsInOutput } from "@/lib/multi-receipt"
import { getFields } from "@/models/fields"
import { splitFileIntoReceipts } from "@/models/receipt-split"
import {
  getDirectorySize,
  getTransactionFileUploadPath,
  getUserUploadsDirectory,
  safePathJoin,
  unsortedFilePath,
  writeBytesIfPossible,
} from "@/lib/files"
import { createFile, deleteFile, getFileById, readFileBytes, updateFile } from "@/models/files"
import { scheduleRematchForTransaction } from "@/lib/schedule-rematch"
import {
  createTransaction,
  TransactionData,
  updateTransactionFiles,
  findDuplicateTransaction,
} from "@/models/transactions"
import { getUserById, updateUser } from "@/models/users"
import { Transaction } from "@/prisma/client"
import { randomUUID } from "crypto"
import { mkdir, readFile, rename } from "fs/promises"
import { revalidatePath } from "next/cache"
import path from "path"

export async function saveFileAsTransactionAction(
  _prevState: ActionState<Transaction> | null,
  formData: FormData
): Promise<ActionState<Transaction>> {
  try {
    const user = await getCurrentUser()
    const validatedForm = transactionFormSchema.safeParse(Object.fromEntries(formData.entries()))

    if (!validatedForm.success) {
      return { success: false, error: readableFormError(validatedForm.error) }
    }

    const missing = missingRequiredFormFieldNames(await getFields(user.id), validatedForm.data)
    if (missing.length > 0) {
      return { success: false, error: `Required fields missing: ${missing.join(", ")}` }
    }

    // Get the file record
    const fileId = formData.get("fileId") as string
    const file = await getFileById(fileId, user.id)
    if (!file) throw new Error("File not found")

    const actor = await getActor()
    if (actor.effectiveRole !== "accounts" && receiptsInOutput(file.cachedParseResult).length > 1) {
      return {
        success: false,
        error: "This image contains multiple receipts. Please upload each receipt as an individual image.",
      }
    }

    const gl = await glPatchFromForm(formData, "create")
    if (!gl.ok) return { success: false, error: gl.error }

    const noReceiptError = noReceiptSaveError(validatedForm.data)
    if (noReceiptError) return { success: false, error: noReceiptError }

    const forceSave = formData.get("forceSave") === "true"
    const transactionData = { ...validatedForm.data, ...gl.patch }

    // --- Deduplication Check ---
    if (!forceSave) {
      const duplicate = await findDuplicateTransaction(user.id, transactionData)

      if (duplicate) {
        return {
          success: false,
          error: "DUPLICATE_FOUND",
          duplicateData: {
            existingTransaction: duplicate.transaction,
            newTransactionData: transactionData,
            resumeIndex: 0,
            match: duplicate.match,
          },
        }
      }
    }

    // Only Accounts say whose expense this is. Without a choice, a cardholder's own upload stays on their card.
    const ccChoice = formData.get("ccUserId")
    let ccUserId: string | null | undefined
    if (actor.effectiveRole === "accounts" && typeof ccChoice === "string") {
      if (ccChoice && !(await getUserById(ccChoice))) return { success: false, error: "Choose the CC user from the list" }
      ccUserId = ccChoice || null
    }

    // Keep ownership with whoever uploaded the receipt, even when Accounts reviews and saves it.
    const transaction = await createTransaction(user.id, transactionData, {
      submittedById: file.submittedById || undefined,
      ...(ccUserId !== undefined ? { ccUserId } : {}),
    })

    // Move file to processed location
    const userUploadsDirectory = getUserUploadsDirectory(user)
    const originalFileName = path.basename(file.path)
    const newRelativeFilePath = getTransactionFileUploadPath(file.id, originalFileName, transaction)

    // Move file to new location and name
    const oldFullFilePath = safePathJoin(userUploadsDirectory, file.path)
    const newFullFilePath = safePathJoin(userUploadsDirectory, newRelativeFilePath)
    try {
      await mkdir(path.dirname(newFullFilePath), { recursive: true })
      await rename(path.resolve(oldFullFilePath), path.resolve(newFullFilePath))
    } catch (error) {
      const stored = await readFileBytes(file.id)
      if (!stored) throw error
    }

    // Update file record
    await updateFile(file.id, user.id, {
      path: newRelativeFilePath,
      isReviewed: true,
    })

    await updateTransactionFiles(transaction.id, user.id, [file.id])

    // Tag keeps ownership on the uploader; rematch their statements in the background.
    scheduleRematchForTransaction(user.id, {
      submittedById: transaction.submittedById,
      fileIds: [file.id],
    })

    revalidatePath("/unsorted")
    revalidatePath("/transactions")
    revalidatePath("/sap")

    return { success: true, data: transaction }
  } catch (error) {
    console.error("Failed to save transaction:", error)
    return { success: false, error: `Failed to save transaction: ${error}` }
  }
}

export async function deleteUnsortedFileAction(
  _prevState: ActionState<Transaction> | null,
  fileId: string
): Promise<ActionState<Transaction>> {
  try {
    const user = await getCurrentUser()
    await deleteFile(fileId, user.id)
    revalidatePath("/unsorted")
    return { success: true }
  } catch (error) {
    console.error("Failed to delete file:", error)
    return { success: false, error: "Failed to delete file" }
  }
}

export async function splitMultipleReceiptsAction(fileId: string): Promise<ActionState<number>> {
  try {
    const actor = await getActor()
    if (actor.effectiveRole !== "accounts") {
      return { success: false, error: "Only Accounts can split multi-receipt images" }
    }
    const user = await getCurrentUser()
    const file = await getFileById(fileId, user.id)
    if (!file) return { success: false, error: "File not found" }

    const receipts = receiptsInOutput(file.cachedParseResult)
    if (receipts.length < 2) {
      return { success: false, error: "No multiple receipts detected in this file" }
    }

    const count = await splitFileIntoReceipts(user, file, receipts)
    revalidatePath("/unsorted")
    return { success: true, data: count }
  } catch (error) {
    console.error("Failed to split multiple receipts:", error)
    return { success: false, error: `Failed to split receipts: ${error}` }
  }
}

export async function splitFileIntoItemsAction(
  _prevState: ActionState<null> | null,
  formData: FormData
): Promise<ActionState<null>> {
  try {
    const user = await getCurrentUser()
    const fileId = formData.get("fileId") as string
    const items = JSON.parse(formData.get("items") as string) as TransactionData[]

    if (!fileId || !items || items.length === 0) {
      return { success: false, error: "File ID and items are required" }
    }

    // Get the original file
    const originalFile = await getFileById(fileId, user.id)
    if (!originalFile) {
      return { success: false, error: "Original file not found" }
    }

    // Get the original file's content
    const userUploadsDirectory = getUserUploadsDirectory(user)
    const originalFilePath = safePathJoin(userUploadsDirectory, originalFile.path)
    const stored = await readFileBytes(originalFile.id)
    const fileContent = stored ?? (await readFile(originalFilePath))

    // Create a new file for each item
    for (const item of items) {
      const fileUuid = randomUUID()
      const fileName = `${originalFile.filename}-part-${item.name}`
      const relativeFilePath = unsortedFilePath(fileUuid, fileName)
      const fullFilePath = safePathJoin(userUploadsDirectory, relativeFilePath)

      // Create directory if it doesn't exist
      await writeBytesIfPossible(fullFilePath, fileContent)

      // Create file record in database with the item data cached
      await createFile(user.id, {
        id: fileUuid,
        filename: fileName,
        path: relativeFilePath,
        mimetype: originalFile.mimetype,
        metadata: originalFile.metadata,
        content: fileContent,
        isSplitted: true,
        cachedParseResult: {
          name: item.name,
          merchant: item.merchant,
          description: item.description,
          total: item.total,
          currencyCode: item.currencyCode,
          categoryCode: item.categoryCode,
          projectCode: item.projectCode,
          type: item.type,
          issuedAt: item.issuedAt,
          note: item.note,
          text: item.text,
        },
      })
    }

    // Delete the original file
    await deleteFile(fileId, user.id)

    // Update user storage used
    const storageUsed = await getDirectorySize(getUserUploadsDirectory(user))
    await updateUser(user.id, { storageUsed })

    revalidatePath("/unsorted")
    return { success: true }
  } catch (error) {
    console.error("Failed to split file into items:", error)
    return { success: false, error: `Failed to split file into items: ${error}` }
  }
}
