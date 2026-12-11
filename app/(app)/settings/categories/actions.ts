"use server"

import { requireAccounts } from "@/lib/access"
import { getCurrentUser } from "@/lib/auth"
import {
  combineFields,
  createNrCode,
  createNrCodeRow,
  deleteNrCode,
  linkNrCode,
  reloadGlCodesFromSheet,
  renameField,
  seedFromSheet,
  setCombinedPostCode,
  setFieldDepartments,
  setNrIgnored,
  splitCombinedField,
  updateNrCodeRow,
  type NrCodeInput,
} from "@/models/gl-departments"
import { revalidatePath } from "next/cache"

export type GlActionResult = { success: true } | { success: false; error: string }

const NAME_MAX = 100
const FOUR_DIGITS = /^\d{4}$/

function cleanName(value: string) {
  return value.trim().slice(0, NAME_MAX)
}

function cleanIds(values: string[]) {
  return [...new Set(values.filter((value) => typeof value === "string" && value.length > 0))]
}

function failure(error: unknown): GlActionResult {
  return { success: false, error: error instanceof Error ? error.message : "Something went wrong. Try again." }
}

// Every action here is Accounts only and works on the company's own records.
async function run(work: (companyId: string) => Promise<unknown>): Promise<GlActionResult> {
  const gate = await requireAccounts()
  if (!gate.ok) return { success: false, error: gate.error }
  const company = await getCurrentUser()
  try {
    await work(company.id)
  } catch (error) {
    return failure(error)
  }
  revalidatePath("/settings/categories")
  revalidatePath("/settings/users")
  revalidatePath("/transactions")
  revalidatePath("/sap")
  return { success: true }
}

export async function setFieldDepartmentsAction(fieldIds: string[], addIds: string[], removeIds: string[]) {
  return run((companyId) =>
    setFieldDepartments(companyId, cleanIds(fieldIds), cleanIds(addIds), cleanIds(removeIds))
  )
}

export async function renameFieldAction(fieldId: string, name: string, postCode: string | null) {
  const clean = cleanName(name)
  if (!clean) return { success: false as const, error: "Enter a name" }
  return run(async (companyId) => {
    const renamed = await renameField(companyId, fieldId, clean)
    // Combined fields can clear the post code by saving null. Single GL codes have no post code.
    if (renamed.combined) await setCombinedPostCode(companyId, fieldId, postCode)
  })
}

export async function combineFieldsAction(fieldIds: string[], name: string, postCode: string | null) {
  const clean = cleanName(name)
  if (!clean) return { success: false as const, error: "Enter a name for the combined field" }
  return run((companyId) => combineFields(companyId, cleanIds(fieldIds), clean, postCode || null))
}

export async function splitFieldAction(fieldId: string) {
  return run((companyId) => splitCombinedField(companyId, fieldId))
}

export async function createNrCodeAction(code: string, name: string) {
  const cleanCode = code.trim()
  const clean = cleanName(name)
  if (!FOUR_DIGITS.test(cleanCode)) return { success: false as const, error: "The code must be 4 digits" }
  if (!clean) return { success: false as const, error: "Enter a name" }
  return run((companyId) => createNrCode(companyId, cleanCode, clean))
}

function nrError(code: string, name: string, efiCode: string | null) {
  if (!FOUR_DIGITS.test(code)) return "The NR code must be 4 digits"
  if (!name) return "Enter an account name"
  if (efiCode && !FOUR_DIGITS.test(efiCode)) return "The GL code must be 4 digits"
  return null
}

function nrInput(input: NrCodeInput): { error: string } | { value: NrCodeInput } {
  const code = input.code.trim()
  const name = cleanName(input.name)
  const efiCode = input.efiCode?.trim() || null
  const error = nrError(code, name, efiCode)
  if (error) return { error }
  return { value: { code, name, efiCode } }
}

export async function createNrCodeRowAction(input: NrCodeInput) {
  const parsed = nrInput(input)
  if ("error" in parsed) return { success: false as const, error: parsed.error }
  return run((companyId) => createNrCodeRow(companyId, parsed.value))
}

export async function updateNrCodeRowAction(nrId: string, input: NrCodeInput) {
  const parsed = nrInput(input)
  if ("error" in parsed) return { success: false as const, error: parsed.error }
  return run((companyId) => updateNrCodeRow(companyId, nrId, parsed.value))
}

export async function deleteNrCodeAction(nrId: string) {
  return run((companyId) => deleteNrCode(companyId, nrId))
}

export async function linkNrCodeAction(nrId: string, efiCode: string | null) {
  const linked = efiCode?.trim() || null
  if (linked && !FOUR_DIGITS.test(linked)) return { success: false as const, error: "The GL code must be 4 digits" }
  return run((companyId) => linkNrCode(companyId, nrId, linked))
}

export async function setNrIgnoredAction(nrId: string, ignored: boolean) {
  return run((companyId) => setNrIgnored(companyId, nrId, ignored))
}

export async function seedFromSheetAction(): Promise<
  { success: true; summary: Awaited<ReturnType<typeof seedFromSheet>> } | { success: false; error: string }
> {
  const gate = await requireAccounts()
  if (!gate.ok) return { success: false, error: gate.error }
  const company = await getCurrentUser()
  try {
    const summary = await seedFromSheet(company.id)
    revalidatePath("/settings/categories")
    revalidatePath("/settings/users")
    return { success: true, summary }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Something went wrong. Try again." }
  }
}

export async function reloadGlCodesFromSheetAction(): Promise<
  { success: true; summary: Awaited<ReturnType<typeof reloadGlCodesFromSheet>> } | { success: false; error: string }
> {
  const gate = await requireAccounts()
  if (!gate.ok) return { success: false, error: gate.error }
  const company = await getCurrentUser()
  try {
    const summary = await reloadGlCodesFromSheet(company.id)
    revalidatePath("/settings/categories")
    revalidatePath("/settings/users")
    revalidatePath("/transactions")
    revalidatePath("/sap")
    return { success: true, summary }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Something went wrong. Try again." }
  }
}
