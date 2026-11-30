"use server"

import { ActionState } from "@/lib/actions"
import { normalizeDocumentKind } from "@/lib/document-kind"
import { prisma } from "@/lib/db"
import { receiptsInOutput } from "@/lib/multi-receipt"
import { updateFile } from "@/models/files"
import { getLLMSettings, getSettings } from "@/models/settings"
import { AnalyzeAttachment } from "./attachments"
import { requestLLM } from "./providers/llmProvider"

export type AnalysisResult = {
  output: Record<string, string>
  tokensUsed: number
  /** Accounts only: the file held several receipts and was split into this many separate entries. */
  splitInto?: number
  /** Cardholders: the image seems to hold this many receipts. It is not split. */
  multipleReceipts?: number
}

export async function analyzeTransaction(
  prompt: string,
  schema: Record<string, unknown>,
  attachments: AnalyzeAttachment[],
  fileId: string,
  userId: string
): Promise<ActionState<AnalysisResult>> {
  const settings = await getSettings(userId)
  const llmSettings = getLLMSettings(settings)

  try {
    const response = await requestLLM(llmSettings, {
      prompt,
      schema,
      attachments,
    })

    if (response.error) {
      throw new Error(response.error)
    }

    const result = response.output
    const tokensUsed = response.tokensUsed || 0
    await keepOwnedCodes(userId, result)
    const documentKind = normalizeDocumentKind(result.documentKind)
    if (documentKind) result.documentKind = documentKind
    else delete result.documentKind
    await cleanReceipts(userId, result)

    console.log("LLM response:", result)
    console.log("LLM tokens used:", tokensUsed)

    await updateFile(fileId, userId, { cachedParseResult: result })

    return {
      success: true,
      data: {
        output: result,
        tokensUsed: tokensUsed,
      },
    }
  } catch (error) {
    console.error("AI Analysis error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to analyze invoice",
    }
  }
}

// Several receipts in one file each get the same clean-up as a single receipt. A file with one receipt keeps no list.
async function cleanReceipts(userId: string, result: Record<string, string>) {
  const loose = result as unknown as Record<string, unknown>
  const receipts = receiptsInOutput(loose)
  if (receipts.length === 0) {
    delete loose.receipts
    return
  }
  for (const receipt of receipts) {
    await keepOwnedCodes(userId, receipt as Record<string, string>)
    const kind = normalizeDocumentKind(receipt.documentKind)
    if (kind) receipt.documentKind = kind
    else delete receipt.documentKind
  }
  loose.receipts = receipts
}

async function keepOwnedCodes(userId: string, result: Record<string, string>) {
  for (const model of ["category", "project"] as const) {
    const key = model === "category" ? "categoryCode" : "projectCode"
    const value = result[key]
    if (!value) continue
    const match = { userId, OR: [{ code: value }, { name: { equals: value, mode: "insensitive" as const } }] }
    let row =
      model === "category"
        ? await prisma.category.findFirst({ where: match })
        : await prisma.project.findFirst({ where: match })
    if (!row && model === "category") {
      const prefix = value.split(/[-\s]/)[0]
      if (prefix && prefix !== value) {
        row = await prisma.category.findFirst({ where: { userId, code: prefix } })
      }
    }
    if (row) result[key] = row.code
    else delete result[key]
  }
}
