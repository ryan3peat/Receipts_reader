import { prisma } from "@/lib/db"
import type { GlFieldRule } from "@/lib/gl-resolve"
import { randomHexColor } from "@/lib/utils"
import { ESSENTIAL_CATEGORIES } from "@/models/gl-codes"
import { SEED_DEPARTMENTS, SEED_EFI_GL_CODES, SEED_NR_CODES, SEED_PEOPLE } from "@/models/gl-department-seed"
import { Prisma } from "@/prisma/client"

export type GlFieldRow = GlFieldRule & { id: string; departmentIds: string[]; sortOrder: number }

export type DepartmentRow = { id: string; code: string; name: string }

export type PersonDepartment = DepartmentRow & { isDefault: boolean }

export async function listDepartments(companyId: string): Promise<DepartmentRow[]> {
  return prisma.department.findMany({
    where: { userId: companyId },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  })
}

export async function listGlFieldRows(companyId: string): Promise<GlFieldRow[]> {
  const rows = await prisma.glField.findMany({
    where: { userId: companyId },
    orderBy: [{ sortOrder: "asc" }, { key: "asc" }],
    include: {
      members: { select: { nrCode: true }, orderBy: { nrCode: "asc" } },
      departments: { select: { department: { select: { id: true, code: true } } } },
    },
  })
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    combined: row.combined,
    postCode: row.postCode,
    sortOrder: row.sortOrder,
    members: row.members.map((member) => member.nrCode),
    departments: row.departments.map((link) => link.department.code),
    departmentIds: row.departments.map((link) => link.department.id),
  }))
}

export async function getGlBoardData(companyId: string) {
  const [departments, fields, nr, efiCodes] = await Promise.all([
    listDepartments(companyId),
    listGlFieldRows(companyId),
    prisma.nrCode.findMany({
      where: { userId: companyId },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, efiCode: true, ignored: true },
    }),
    prisma.category.findMany({
      where: { userId: companyId },
      orderBy: { code: "asc" },
      select: { code: true, name: true },
    }),
  ])
  return { departments, fields, nr, efiCodes }
}

export async function personDepartments(companyId: string, personId: string): Promise<PersonDepartment[]> {
  const rows = await prisma.userDepartment.findMany({
    where: { userId: personId, department: { userId: companyId } },
    select: { isDefault: true, department: { select: { id: true, code: true, name: true } } },
  })
  return rows
    .map((row) => ({ ...row.department, isDefault: row.isDefault }))
    .sort((a, b) => a.code.localeCompare(b.code))
}

/** Every person's departments, for the People page. */
export async function departmentsByPerson(companyId: string) {
  const rows = await prisma.userDepartment.findMany({
    where: { department: { userId: companyId } },
    select: { userId: true, isDefault: true, department: { select: { id: true, code: true, name: true } } },
  })
  const byPerson = new Map<string, PersonDepartment[]>()
  for (const row of rows) {
    const list = byPerson.get(row.userId) ?? []
    list.push({ ...row.department, isDefault: row.isDefault })
    byPerson.set(row.userId, list)
  }
  for (const list of byPerson.values()) list.sort((a, b) => a.code.localeCompare(b.code))
  return byPerson
}

/** GL choices a cardholder can pick: those shown to at least one of their departments. */
export async function personGlFields(companyId: string, personId: string): Promise<GlFieldRule[]> {
  const mine = await personDepartments(companyId, personId)
  if (mine.length === 0) return []
  const codes = mine.map((department) => department.code)
  const rules = await listGlFieldRows(companyId)
  return rules
    .filter((rule) => codes.some((code) => rule.departments.includes(code)))
    .map(({ id: _id, departmentIds: _ids, sortOrder: _order, ...rule }) => rule)
}

// ---------- Department assignments for people ----------

export async function setPersonDepartments(companyId: string, personId: string, codes: string[], defaultCode: string) {
  const departments = await listDepartments(companyId)
  const wanted = departments.filter((department) => codes.includes(department.code))
  const defaultId = wanted.find((department) => department.code === defaultCode)?.id ?? wanted[0]?.id
  const allIds = departments.map((department) => department.id)

  await prisma.$transaction([
    prisma.userDepartment.deleteMany({ where: { userId: personId, departmentId: { in: allIds } } }),
    prisma.userDepartment.createMany({
      data: wanted.map((department) => ({
        userId: personId,
        departmentId: department.id,
        isDefault: department.id === defaultId,
      })),
    }),
  ])
}

// ---------- GL fields ----------

export async function setFieldDepartments(companyId: string, fieldIds: string[], addIds: string[], removeIds: string[]) {
  const [fields, departments] = await Promise.all([
    prisma.glField.findMany({ where: { userId: companyId, id: { in: fieldIds } }, select: { id: true } }),
    listDepartments(companyId),
  ])
  const ownFieldIds = fields.map((field) => field.id)
  const ownDepartmentIds = new Set(departments.map((department) => department.id))
  const adds = addIds.filter((id) => ownDepartmentIds.has(id))
  const removes = removeIds.filter((id) => ownDepartmentIds.has(id))

  const operations: Prisma.PrismaPromise<unknown>[] = [
    prisma.glFieldDepartment.deleteMany({
      where: { fieldId: { in: ownFieldIds }, departmentId: { in: removes } },
    }),
  ]
  if (adds.length > 0) {
    operations.push(
      prisma.glFieldDepartment.createMany({
        data: ownFieldIds.flatMap((fieldId) => adds.map((departmentId) => ({ fieldId, departmentId }))),
        skipDuplicates: true,
      })
    )
  }
  await prisma.$transaction(operations)
}

export async function renameField(companyId: string, fieldId: string, name: string) {
  const field = await prisma.glField.findFirst({
    where: { id: fieldId, userId: companyId },
    include: { members: { select: { nrCode: true } } },
  })
  if (!field) throw new Error("Not found")

  await prisma.$transaction(async (tx) => {
    await tx.glField.update({ where: { id: fieldId }, data: { name } })
    // Single fields share their name with the Essential Flavours category cardholders pick in forms.
    if (!field.combined && field.members.length === 1) {
      await tx.category.updateMany({
        where: { userId: companyId, code: field.members[0].nrCode },
        data: { name },
      })
    }
  })
  return { combined: field.combined }
}

export async function setCombinedPostCode(companyId: string, fieldId: string, postCode: string | null) {
  const field = await prisma.glField.findFirst({
    where: { id: fieldId, userId: companyId },
    include: { members: { select: { nrCode: true } } },
  })
  if (!field || !field.combined) throw new Error("Only combined fields have a post code")
  if (postCode && !field.members.some((member) => member.nrCode === postCode)) {
    throw new Error("The post code must be one of the combined codes")
  }
  await prisma.glField.update({ where: { id: fieldId }, data: { postCode } })
}

export async function combineFields(companyId: string, fieldIds: string[], name: string, postCode: string | null) {
  const rows = (await listGlFieldRows(companyId)).filter((row) => fieldIds.includes(row.id))
  if (rows.length < 2) throw new Error("Choose at least two GL codes to combine")
  const members = [...new Set(rows.flatMap((row) => row.members))]
  if (postCode && !members.includes(postCode)) throw new Error("The post code must be one of the combined codes")
  const departmentIds = [...new Set(rows.flatMap((row) => row.departmentIds))]
  const sortOrder = Math.min(...rows.map((row) => row.sortOrder ?? 0))

  await prisma.$transaction(async (tx) => {
    await tx.glField.deleteMany({ where: { userId: companyId, id: { in: rows.map((row) => row.id) } } })
    const created = await tx.glField.create({
      data: {
        userId: companyId,
        key: `combo-${crypto.randomUUID().slice(0, 8)}`,
        name,
        combined: true,
        postCode,
        sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
      },
    })
    await tx.glFieldMember.createMany({ data: members.map((nrCode) => ({ fieldId: created.id, nrCode })) })
    if (departmentIds.length > 0) {
      await tx.glFieldDepartment.createMany({
        data: departmentIds.map((departmentId) => ({ fieldId: created.id, departmentId })),
      })
    }
  })
}

/** Puts a combined field back into one field per code, keeping its department visibility. */
export async function splitCombinedField(companyId: string, fieldId: string) {
  const rows = await listGlFieldRows(companyId)
  const combined = rows.find((row) => row.id === fieldId)
  if (!combined || !combined.combined) throw new Error("Only combined fields can be split")
  const categories = await prisma.category.findMany({
    where: { userId: companyId, code: { in: combined.members } },
    select: { code: true, name: true },
  })
  const nameOf = new Map(categories.map((category) => [category.code, category.name]))

  await prisma.$transaction(async (tx) => {
    await tx.glField.delete({ where: { id: fieldId } })
    for (const [index, nrCode] of combined.members.entries()) {
      const field = await tx.glField.upsert({
        where: { userId_key: { userId: companyId, key: nrCode } },
        update: { name: nameOf.get(nrCode) ?? nrCode, combined: false, postCode: null },
        create: {
          userId: companyId,
          key: nrCode,
          name: nameOf.get(nrCode) ?? nrCode,
          sortOrder: index,
        },
      })
      await tx.glFieldMember.createMany({ data: [{ fieldId: field.id, nrCode }], skipDuplicates: true })
      if (combined.departmentIds.length > 0) {
        await tx.glFieldDepartment.createMany({
          data: combined.departmentIds.map((departmentId) => ({ fieldId: field.id, departmentId })),
          skipDuplicates: true,
        })
      }
    }
  })
}

/** Creates an Essential Flavours GL code. It is not shown to anyone until it is added to a department. */
export async function createNrCode(companyId: string, code: string, name: string) {
  const existingField = await prisma.glField.findFirst({ where: { userId: companyId, key: code } })
  if (existingField) throw new Error(`GL code ${code} is already on the board`)
  const category = await prisma.category.findFirst({ where: { userId: companyId, code } })

  await prisma.$transaction(async (tx) => {
    if (!category) {
      await tx.category.create({
        data: { userId: companyId, code, name, color: randomHexColor(), llm_prompt: name },
      })
    }
    const field = await tx.glField.create({ data: { userId: companyId, key: code, name: category?.name ?? name } })
    await tx.glFieldMember.create({ data: { fieldId: field.id, nrCode: code } })
  })
}

// ---------- Network Research codes ----------

const FOUR_DIGITS = /^\d{4}$/

export type NrCodeInput = { code: string; name: string; efiCode: string | null }

function linkedEfi(efiCode: string | null) {
  const value = efiCode?.trim() || null
  if (value && !FOUR_DIGITS.test(value)) throw new Error("The GL code must be 4 digits")
  return value
}

function duplicateNr(error: unknown, code: string): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new Error(`NR code ${code} already exists`)
  }
  throw error
}

/** Points an NR code at an Essential Flavours code, or clears the link. Linking clears ignored. */
export async function linkNrCode(companyId: string, nrId: string, efiCode: string | null) {
  const nr = await prisma.nrCode.findFirst({ where: { id: nrId, userId: companyId } })
  if (!nr) throw new Error("Not found")
  const linked = linkedEfi(efiCode)
  await prisma.nrCode.update({
    where: { id: nrId },
    data: { efiCode: linked, ignored: linked ? false : nr.ignored },
  })
}

export async function createNrCodeRow(companyId: string, input: NrCodeInput) {
  const code = input.code.trim()
  if (!FOUR_DIGITS.test(code)) throw new Error("The NR code must be 4 digits")
  const efiCode = linkedEfi(input.efiCode)
  try {
    await prisma.nrCode.create({
      data: { userId: companyId, code, name: input.name, efiCode, ignored: false },
    })
  } catch (error) {
    duplicateNr(error, code)
  }
}

export async function updateNrCodeRow(companyId: string, nrId: string, input: NrCodeInput) {
  const nr = await prisma.nrCode.findFirst({ where: { id: nrId, userId: companyId } })
  if (!nr) throw new Error("Not found")
  const code = input.code.trim()
  if (!FOUR_DIGITS.test(code)) throw new Error("The NR code must be 4 digits")
  const efiCode = linkedEfi(input.efiCode)
  try {
    await prisma.nrCode.update({
      where: { id: nrId },
      data: { code, name: input.name, efiCode, ignored: efiCode ? false : nr.ignored },
    })
  } catch (error) {
    duplicateNr(error, code)
  }
}

export async function deleteNrCode(companyId: string, nrId: string) {
  const result = await prisma.nrCode.deleteMany({ where: { id: nrId, userId: companyId } })
  if (result.count === 0) throw new Error("Not found")
}

/** Ignoring is only for NR codes that are not linked to an EFI code. Accounts can restore them at any time. */
export async function setNrIgnored(companyId: string, nrId: string, ignored: boolean) {
  const nr = await prisma.nrCode.findFirst({ where: { id: nrId, userId: companyId } })
  if (!nr) throw new Error("Not found")
  if (ignored && nr.efiCode) throw new Error("Unlink this code from its GL code before ignoring it")
  await prisma.nrCode.update({ where: { id: nrId }, data: { ignored } })
}

// ---------- Load from the spreadsheet ----------

export type SheetLoadSummary = {
  departments: number
  nrCodes: number
  glFields: number
  peopleMatched: number
  unmatched: string[]
}

/** Replaces the GL board and NR list from the workbook. Departments and people are left in place. */
async function syncCodes(tx: Prisma.TransactionClient, companyId: string) {
  const departments = await tx.department.findMany({
    where: { userId: companyId },
    select: { id: true, code: true },
  })
  const departmentId = new Map(departments.map((department) => [department.code, department.id]))

  const existingCodes = new Set(
    (await tx.category.findMany({ where: { userId: companyId }, select: { code: true } })).map((row) => row.code)
  )
  const missing = SEED_EFI_GL_CODES.filter((efi) => !existingCodes.has(efi.code)).map((efi) => {
    const essential = ESSENTIAL_CATEGORIES.find((category) => category.code === efi.code)
    return {
      userId: companyId,
      code: efi.code,
      name: essential?.name ?? efi.name,
      color: essential?.color ?? randomHexColor(),
      llm_prompt: essential?.llm_prompt ?? efi.name,
    }
  })
  if (missing.length > 0) await tx.category.createMany({ data: missing })

  const fieldIds = (await tx.glField.findMany({ where: { userId: companyId }, select: { id: true } })).map(
    (field) => field.id
  )
  if (fieldIds.length > 0) {
    await tx.glFieldDepartment.deleteMany({ where: { fieldId: { in: fieldIds } } })
    await tx.glFieldMember.deleteMany({ where: { fieldId: { in: fieldIds } } })
  }
  await tx.glField.deleteMany({ where: { userId: companyId } })

  for (const [index, efi] of SEED_EFI_GL_CODES.entries()) {
    const field = await tx.glField.create({
      data: { userId: companyId, key: efi.code, name: efi.name, sortOrder: index },
    })
    await tx.glFieldMember.create({ data: { fieldId: field.id, nrCode: efi.code } })
    const links = efi.departments.flatMap((code) => {
      const id = departmentId.get(code)
      return id ? [{ fieldId: field.id, departmentId: id }] : []
    })
    if (links.length > 0) await tx.glFieldDepartment.createMany({ data: links })
  }

  await tx.nrCode.deleteMany({ where: { userId: companyId } })
  await tx.nrCode.createMany({
    data: SEED_NR_CODES.map((row) => ({
      userId: companyId,
      code: row.code,
      name: row.name,
      efiCode: row.efi,
    })),
  })
}

export async function seedFromSheet(companyId: string): Promise<SheetLoadSummary> {
  const existing = await prisma.department.count({ where: { userId: companyId } })
  if (existing > 0) throw new Error("Departments are already set up")

  const unmatched: string[] = []
  let matchedPeople = 0

  await prisma.$transaction(
    async (tx) => {
      await tx.department.createMany({
        data: SEED_DEPARTMENTS.map((department) => ({ userId: companyId, code: department.code, name: department.name })),
      })
      const departments = await tx.department.findMany({ where: { userId: companyId }, select: { id: true, code: true } })
      const departmentId = new Map(departments.map((department) => [department.code, department.id]))

      for (const person of SEED_PEOPLE) {
        const user = await tx.user.findFirst({ where: { employeeCode: person.employeeCode }, select: { id: true } })
        if (!user) {
          unmatched.push(`${person.name} (${person.employeeCode})`)
          continue
        }
        matchedPeople += 1
        await tx.userDepartment.createMany({
          data: person.departments.map((code, index) => ({
            userId: user.id,
            departmentId: departmentId.get(code) as string,
            isDefault: index === 0,
          })),
          skipDuplicates: true,
        })
      }

      await syncCodes(tx, companyId)
    },
    { timeout: 60_000 }
  )

  return {
    departments: SEED_DEPARTMENTS.length,
    nrCodes: SEED_NR_CODES.length,
    glFields: SEED_EFI_GL_CODES.length,
    peopleMatched: matchedPeople,
    unmatched,
  }
}

/** Replaces the GL board and NR list when departments already exist. People stay as they are. */
export async function reloadGlCodesFromSheet(companyId: string): Promise<SheetLoadSummary> {
  const departments = await prisma.department.count({ where: { userId: companyId } })
  if (departments === 0) throw new Error("Load departments from the sheet first")

  await prisma.$transaction(async (tx) => syncCodes(tx, companyId), { timeout: 60_000 })

  return {
    departments,
    nrCodes: SEED_NR_CODES.length,
    glFields: SEED_EFI_GL_CODES.length,
    peopleMatched: 0,
    unmatched: [],
  }
}
