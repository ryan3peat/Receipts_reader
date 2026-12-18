import { prisma } from "@/lib/db"
import {
  DEFAULT_CATEGORIES,
  DEFAULT_CURRENCIES,
  DEFAULT_FIELDS,
  DEFAULT_PROJECTS,
  DEFAULT_SETTINGS,
} from "@/models/defaults-data"

export {
  DEFAULT_CATEGORIES,
  DEFAULT_CURRENCIES,
  DEFAULT_FIELDS,
  DEFAULT_PROMPT_ANALYSE_NEW_FILE,
  DEFAULT_PROJECTS,
  DEFAULT_SETTINGS,
} from "@/models/defaults-data"

export async function createUserDefaults(userId: string) {
  // Default projects
  for (const project of DEFAULT_PROJECTS) {
    await prisma.project.upsert({
      where: { userId_code: { code: project.code, userId } },
      update: { name: project.name, color: project.color, llm_prompt: project.llm_prompt },
      create: { ...project, userId },
    })
  }

  // Default categories
  for (const category of DEFAULT_CATEGORIES) {
    await prisma.category.upsert({
      where: { userId_code: { code: category.code, userId } },
      update: { name: category.name, color: category.color, llm_prompt: category.llm_prompt },
      create: { ...category, userId },
    })
  }

  // Default currencies
  for (const currency of DEFAULT_CURRENCIES) {
    await prisma.currency.upsert({
      where: { userId_code: { code: currency.code, userId } },
      update: { name: currency.name },
      create: { ...currency, userId },
    })
  }

  // Default fields
  for (const field of DEFAULT_FIELDS) {
    await prisma.field.upsert({
      where: { userId_code: { code: field.code, userId } },
      update: {
        name: field.name,
        type: field.type,
        llm_prompt: field.llm_prompt,
        isVisibleInList: field.isVisibleInList,
        isVisibleInAnalysis: field.isVisibleInAnalysis,
        isRequired: field.isRequired,
        isExtra: field.isExtra,
      },
      create: { ...field, userId },
    })
  }

  // Default settings
  for (const setting of DEFAULT_SETTINGS) {
    await prisma.setting.upsert({
      where: { userId_code: { code: setting.code, userId } },
      update: { name: setting.name, description: setting.description, value: setting.value },
      create: { ...setting, userId },
    })
  }
}

export async function isDatabaseEmpty(userId: string) {
  const fieldsCount = await prisma.field.count({ where: { userId } })
  return fieldsCount === 0
}

/** Insert default fields added after this account was created. Existing fields are left as the user set them. */
export async function ensureDefaultFields(userId: string) {
  const existing = await prisma.field.findMany({
    where: { userId },
    select: { code: true },
  })
  const have = new Set(existing.map((field) => field.code))

  for (const field of DEFAULT_FIELDS) {
    if (have.has(field.code)) continue
    await prisma.field.upsert({
      where: { userId_code: { code: field.code, userId } },
      update: {},
      create: { ...field, userId },
    })
  }

  // Only rewrite documentKind when an older install still has the hidden defaults.
  const documentKind = await prisma.field.findFirst({
    where: { userId, code: "documentKind" },
    select: { isVisibleInList: true, isVisibleInAnalysis: true },
  })
  if (documentKind && (!documentKind.isVisibleInList || !documentKind.isVisibleInAnalysis)) {
    await prisma.field.updateMany({
      where: { userId, code: "documentKind" },
      data: {
        name: "Document",
        isVisibleInList: true,
        isVisibleInAnalysis: true,
        isExtra: true,
        llm_prompt:
          "What this document is. Return exactly one of: invoice, receipt, payment_confirmation. Use invoice for a tax invoice. Use receipt for a till or purchase receipt. Use payment_confirmation for a payment or bank confirmation that is not a tax invoice.",
      },
    })
  }

  // Rename the receipt date column when it still has an old default label.
  await prisma.field.updateMany({
    where: { userId, code: "issuedAt", name: { in: ["Issued At", "Invoice Date"] } },
    data: {
      name: "Transaction Date",
      llm_prompt: "transaction / invoice date (YYYY-MM-DD format)",
    },
  })

  // Ask for the invoice number on the analyse prompt when that rule is not there yet.
  const prompt = await prisma.setting.findUnique({
    where: { userId_code: { userId, code: "prompt_analyse_new_file" } },
    select: { value: true },
  })
  const invoiceRule =
    "- invoiceNumber is the invoice or receipt number printed on the document. Leave it blank when there is no number. Do not use an ABN, card number, or account number.\n"
  const blankRule = "- If you cannot find a value, leave it blank."
  if (prompt?.value && !prompt.value.includes("invoiceNumber") && prompt.value.includes(blankRule)) {
    await prisma.setting.update({
      where: { userId_code: { userId, code: "prompt_analyse_new_file" } },
      data: { value: prompt.value.replace(blankRule, `${invoiceRule}${blankRule}`) },
    })
  }
}
