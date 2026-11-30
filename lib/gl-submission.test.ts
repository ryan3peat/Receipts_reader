import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/access", () => ({ getActor: vi.fn() }))
vi.mock("@/models/gl-departments", () => ({
  listDepartments: vi.fn(),
  listGlFieldRows: vi.fn(),
  personDepartments: vi.fn(),
}))

import { getActor } from "@/lib/access"
import { glPatchFromForm } from "@/lib/gl-submission"
import { listDepartments } from "@/models/gl-departments"

type Actor = Awaited<ReturnType<typeof getActor>>

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getActor).mockResolvedValue({
    effectiveRole: "accounts",
    companyUser: { id: "company" },
    user: { id: "accounts-user" },
  } as unknown as Actor)
  vi.mocked(listDepartments).mockResolvedValue([
    { id: "1", code: "03", name: "Production Admin" },
    { id: "2", code: "04", name: "Sales" },
  ])
})

describe("glPatchFromForm for Accounts", () => {
  it("keeps the NR code Accounts chose and saves the department split they set", async () => {
    const result = await glPatchFromForm(
      form({ categoryCode: "2210", departmentSplits: JSON.stringify([{ code: "03", percent: 60 }, { code: "04", percent: 40 }]) }),
      "create"
    )

    expect(result).toEqual({
      ok: true,
      patch: {
        categoryCode: "2210",
        departmentSplits: [
          { code: "03", percent: 60 },
          { code: "04", percent: 40 },
        ],
      },
    })
  })

  it("can charge the whole receipt to a single other department", async () => {
    const result = await glPatchFromForm(
      form({ categoryCode: "2210", departmentSplits: JSON.stringify([{ code: "04", percent: 100 }]) }),
      "create"
    )

    expect(result).toMatchObject({ ok: true, patch: { departmentSplits: [{ code: "04", percent: 100 }] } })
  })

  it("starts a new receipt with no split when none is sent", async () => {
    const result = await glPatchFromForm(form({ categoryCode: "2210", departmentSplits: "" }), "create")

    expect(result).toEqual({ ok: true, patch: { categoryCode: "2210", departmentSplits: null } })
  })

  it("leaves the split alone when editing without one", async () => {
    const result = await glPatchFromForm(form({ categoryCode: "2210" }), "update")

    expect(result).toEqual({ ok: true, patch: { categoryCode: "2210" } })
  })

  it("refuses a split that does not add up to 100", async () => {
    const result = await glPatchFromForm(
      form({ categoryCode: "2210", departmentSplits: JSON.stringify([{ code: "03", percent: 60 }, { code: "04", percent: 30 }]) }),
      "create"
    )

    expect(result).toEqual({ ok: false, error: "Department split adds up to 90%, it must be 100%" })
  })

  it("refuses a department that does not exist", async () => {
    const result = await glPatchFromForm(
      form({ categoryCode: "2210", departmentSplits: JSON.stringify([{ code: "99", percent: 100 }]) }),
      "create"
    )

    expect(result.ok).toBe(false)
  })

  it("refuses a split that cannot be read", async () => {
    const result = await glPatchFromForm(form({ categoryCode: "2210", departmentSplits: "{not json" }), "create")

    expect(result).toEqual({ ok: false, error: "The department split could not be read. Try again." })
  })
})
