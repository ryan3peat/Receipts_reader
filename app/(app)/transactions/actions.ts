"use server"

import { readableFormError, transactionFormSchema } from "@/forms/transactions"
import { getActor, requireAccounts } from "@/lib/access"
import { ActionState } from "@/lib/actions"
import { getCurrentUser, isSubscriptionExpired } from "@/lib/auth"
import { missingRequiredFormFieldNames } from "@/lib/field-validation"
import { glPatchFromForm } from "@/lib/gl-submission"
import { scheduleRematchForTransaction } from "@/lib/schedule-rematch"
import { noReceiptSaveError } from "@/lib/no-receipt"
import { isManualTransactionStatus } from "@/lib/transaction-status"
import {
  getDirectorySize,
  getTransactionFileUploadPath,
  getUserUploadsDirectory,
  isEnoughStorageToUploadFile,
  safePathJoin,
  writeBytesIfPossible,
} from "@/lib/files"
import { getFields, updateField } from "@/models/fields"
import { createFile, deleteFile } from "@/models/files"
import {
  bulkDeleteTransactions,
  bulkSetTransactionStatus,
  createTransaction,
  deleteTransaction,
  getTransactionById,
  updateTransaction,
  updateTransactionFiles,
  findDuplicateTransaction,
} from "@/models/transactions"
import { updateUser } from "@/models/users"
import type { TransactionData } from "@/models/transactions"
import { Transaction } from "@/prisma/client"
import { randomUUID } from "crypto"
import { revalidatePath } from "next/cache"

export async function createTransactionAction(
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

    const gl = await glPatchFromForm(formData, "create")
    if (!gl.ok) return { success: false, error: gl.error }

    const noReceiptError = noReceiptSaveError(validatedForm.data)
    if (noReceiptError) return { success: false, error: noReceiptError }

    const forceSave = formData.get("forceSave") === "true"
    const transactionData = { ...validatedForm.data, ...gl.patch } as TransactionData

    // --- Perform the deduplication check FIRST ---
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

    const newTransaction = await createTransaction(user.id, transactionData)

    scheduleRematchForTransaction(user.id, {
      submittedById: newTransaction.submittedById,
      fileIds: Array.isArray(newTransaction.files) ? (newTransaction.files as string[]) : [],
    })

    revalidatePath("/transactions")
    revalidatePath("/sap")
    return { success: true, data: newTransaction }
  } catch (error) {
    console.error("Failed to create transaction:", error)
    return { success: false, error: "Failed to create transaction" }
  }
}

export async function saveTransactionAction(
  _prevState: ActionState<Transaction> | null,
  formData: FormData
): Promise<ActionState<Transaction>> {
  try {
    const user = await getCurrentUser()
    const transactionId = formData.get("transactionId") as string
    const validatedForm = transactionFormSchema.safeParse(Object.fromEntries(formData.entries()))

    if (!validatedForm.success) {
      return { success: false, error: readableFormError(validatedForm.error) }
    }

    const missing = missingRequiredFormFieldNames(await getFields(user.id), validatedForm.data)
    if (missing.length > 0) {
      return { success: false, error: `Required fields missing: ${missing.join(", ")}` }
    }

    const gl = await glPatchFromForm(formData, "update")
    if (!gl.ok) return { success: false, error: gl.error }

    const noReceiptError = noReceiptSaveError(validatedForm.data)
    if (noReceiptError) return { success: false, error: noReceiptError }

    // Only Accounts choose the CC user. An empty choice clears it.
    const ccChoice = formData.get("ccUserId")
    const actor = await getActor()
    const ccUserId = actor.effectiveRole === "accounts" && typeof ccChoice === "string" ? ccChoice || null : undefined

    const transaction = await updateTransaction(
      transactionId,
      user.id,
      { ...validatedForm.data, ...gl.patch } as TransactionData,
      { ccUserId }
    )

    scheduleRematchForTransaction(user.id, {
      submittedById: transaction.submittedById,
      fileIds: Array.isArray(transaction.files) ? (transaction.files as string[]) : [],
    })

    revalidatePath("/transactions")
    revalidatePath("/sap")
    return { success: true, data: transaction }
  } catch (error) {
    console.error("Failed to update transaction:", error)
    return { success: false, error: "Failed to save transaction" }
  }
}

export async function deleteTransactionAction(
  _prevState: ActionState<Transaction> | null,
  transactionId: string
): Promise<ActionState<Transaction>> {
  try {
    const user = await getCurrentUser()
    const transaction = await getTransactionById(transactionId, user.id)
    if (!transaction) throw new Error("Transaction not found")

    await deleteTransaction(transaction.id, user.id)

    revalidatePath("/transactions")

    return { success: true, data: transaction }
  } catch (error) {
    console.error("Failed to delete transaction:", error)
    return { success: false, error: "Failed to delete transaction" }
  }
}

export async function deleteTransactionFileAction(
  transactionId: string,
  fileId: string
): Promise<ActionState<Transaction>> {
  if (!fileId || !transactionId) {
    return { success: false, error: "File ID and transaction ID are required" }
  }

  const user = await getCurrentUser()
  const transaction = await getTransactionById(transactionId, user.id)
  if (!transaction) {
    return { success: false, error: "Transaction not found" }
  }

  await updateTransactionFiles(
    transactionId,
    user.id,
    transaction.files ? (transaction.files as string[]).filter((id) => id !== fileId) : []
  )

  await deleteFile(fileId, user.id)

  // Update user storage used
  const storageUsed = await getDirectorySize(getUserUploadsDirectory(user))
  await updateUser(user.id, { storageUsed })

  revalidatePath(`/transactions/${transactionId}`)
  return { success: true, data: transaction }
}

export async function uploadTransactionFilesAction(formData: FormData): Promise<ActionState<Transaction>> {
  try {
    const transactionId = formData.get("transactionId") as string
    const files = formData.getAll("files") as File[]

    if (!files || !transactionId) {
      return { success: false, error: "No files or transaction ID provided" }
    }

    const user = await getCurrentUser()
    const transaction = await getTransactionById(transactionId, user.id)
    if (!transaction) {
      return { success: false, error: "Transaction not found" }
    }

    const userUploadsDirectory = getUserUploadsDirectory(user)

    // Check limits
    const totalFileSize = files.reduce((acc, file) => acc + file.size, 0)
    if (!isEnoughStorageToUploadFile(user, totalFileSize)) {
      return { success: false, error: `Insufficient storage to upload new files` }
    }

    if (isSubscriptionExpired(user)) {
      return {
        success: false,
        error: "Your subscription has expired, please upgrade your account or buy new subscription plan",
      }
    }

    const fileRecords = await Promise.all(
      files.map(async (file) => {
        const fileUuid = randomUUID()
        const relativeFilePath = getTransactionFileUploadPath(fileUuid, file.name, transaction)
        const arrayBuffer = await file.arrayBuffer()
        const buffer = Buffer.from(arrayBuffer)

        const fullFilePath = safePathJoin(userUploadsDirectory, relativeFilePath)
        await writeBytesIfPossible(fullFilePath, buffer)

        // Create file record in database, with the photo bytes kept for the audit trail
        const fileRecord = await createFile(user.id, {
          id: fileUuid,
          filename: file.name,
          path: relativeFilePath,
          mimetype: file.type,
          isReviewed: true,
          metadata: {
            size: file.size,
            lastModified: file.lastModified,
          },
          content: buffer,
        })

        return fileRecord
      })
    )

    // Update invoice with the new file ID
    await updateTransactionFiles(
      transactionId,
      user.id,
      transaction.files
        ? [...(transaction.files as string[]), ...fileRecords.map((file) => file.id)]
        : fileRecords.map((file) => file.id)
    )

    // Update user storage used
    let storageUsed = (user.storageUsed || 0) + totalFileSize
    try {
      storageUsed = await getDirectorySize(getUserUploadsDirectory(user))
    } catch {
      // Hosted uploads have no disk folder. The bytes are stored on the file row.
    }
    await updateUser(user.id, { storageUsed })

    revalidatePath(`/transactions/${transactionId}`)
    return { success: true }
  } catch (error) {
    console.error("Upload error:", error)
    return { success: false, error: `File upload failed: ${error}` }
  }
}

export async function bulkDeleteTransactionsAction(transactionIds: string[]) {
  try {
    const user = await getCurrentUser()
    const ids = Array.isArray(transactionIds)
      ? [...new Set(transactionIds.filter((id) => typeof id === "string"))]
      : []
    const { count } = await bulkDeleteTransactions(ids, user.id)
    revalidatePath("/transactions")
    if (count < ids.length) {
      return {
        success: false,
        error: `Deleted ${count} of ${ids.length}. The rest no longer exist or are not yours to delete.`,
      }
    }
    return { success: true }
  } catch (error) {
    console.error("Failed to delete transactions:", error)
    return { success: false, error: "Failed to delete transactions" }
  }
}

export async function bulkSetTransactionStatusAction(transactionIds: string[], status: string) {
  const gate = await requireAccounts()
  if (!gate.ok) return { success: false, error: gate.error }
  if (!isManualTransactionStatus(status)) return { success: false, error: "Unknown status" }

  try {
    const user = await getCurrentUser()
    const ids = Array.isArray(transactionIds)
      ? [...new Set(transactionIds.filter((id) => typeof id === "string"))]
      : []
    const { count } = await bulkSetTransactionStatus(ids, user.id, status)
    revalidatePath("/transactions")
    revalidatePath("/employees")
    return { success: true, count, skipped: ids.length - count }
  } catch (error) {
    console.error("Failed to update transaction status:", error)
    return { success: false, error: "Failed to update status" }
  }
}

export async function updateFieldVisibilityAction(fieldCode: string, isVisible: boolean) {
  try {
    const user = await getCurrentUser()
    await updateField(user.id, fieldCode, {
      isVisibleInList: isVisible,
    })
    return { success: true }
  } catch (error) {
    console.error("Failed to update field visibility:", error)
    return { success: false, error: "Failed to update field visibility" }
  }
}
