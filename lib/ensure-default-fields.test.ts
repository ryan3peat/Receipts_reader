import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  field: { findMany: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
}))

vi.mock("@/lib/db", () => ({ prisma: { field: mocks.field } }))

import { DEFAULT_FIELDS } from "@/models/defaults-data"
import { ensureDefaultFields } from "@/models/defaults"

beforeEach(() => {
  vi.clearAllMocks()
  mocks.field.upsert.mockResolvedValue({ id: "field" })
  mocks.field.findFirst.mockResolvedValue(null)
  mocks.field.updateMany.mockResolvedValue({ count: 0 })
})

describe("ensureDefaultFields", () => {
  it("includes Net Amount after GST in the default column list", () => {
    expect(DEFAULT_FIELDS.find((field) => field.code === "netAmountAfterGst")?.name).toBe("Net Amount after GST")
  })

  it("names the receipt date Transaction Date and includes Upload Date", () => {
    expect(DEFAULT_FIELDS.find((field) => field.code === "issuedAt")?.name).toBe("Transaction Date")
    expect(DEFAULT_FIELDS.find((field) => field.code === "uploadedAt")).toMatchObject({
      name: "Upload Date",
      isVisibleInList: true,
      isVisibleInAnalysis: false,
      isRequired: false,
    })
  })

  it("ends the column list with CC User then Submitted By, both visible and hidden from forms", () => {
    const codes = DEFAULT_FIELDS.map((field) => field.code)
    expect(codes.slice(-2)).toEqual(["ccUser", "submittedBy"])
    for (const code of ["ccUser", "submittedBy"]) {
      const field = DEFAULT_FIELDS.find((item) => item.code === code)
      expect(field).toMatchObject({ isVisibleInList: true, isVisibleInAnalysis: false, isRequired: false })
    }
  })

  it("adds only fields this account does not have yet", async () => {
    mocks.field.findMany.mockResolvedValue(
      DEFAULT_FIELDS.filter((field) => field.code !== "netAmountAfterGst").map((field) => ({ code: field.code }))
    )

    await ensureDefaultFields("user-1")

    expect(mocks.field.upsert).toHaveBeenCalledTimes(1)
    expect(mocks.field.upsert).toHaveBeenCalledWith({
      where: { userId_code: { code: "netAmountAfterGst", userId: "user-1" } },
      update: {},
      create: expect.objectContaining({
        code: "netAmountAfterGst",
        name: "Net Amount after GST",
        userId: "user-1",
        isVisibleInList: false,
        isExtra: false,
      }),
    })
  })

  it("leaves an account that already has every default field unchanged", async () => {
    mocks.field.findMany.mockResolvedValue(DEFAULT_FIELDS.map((field) => ({ code: field.code })))

    await ensureDefaultFields("user-1")

    expect(mocks.field.upsert).not.toHaveBeenCalled()
  })

  it("renames Issued At / Invoice Date to Transaction Date when still on an old label", async () => {
    mocks.field.findMany.mockResolvedValue(DEFAULT_FIELDS.map((field) => ({ code: field.code })))

    await ensureDefaultFields("user-1")

    expect(mocks.field.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", code: "issuedAt", name: { in: ["Issued At", "Invoice Date"] } },
      data: {
        name: "Transaction Date",
        llm_prompt: "transaction / invoice date (YYYY-MM-DD format)",
      },
    })
  })
})
