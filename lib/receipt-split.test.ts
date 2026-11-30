import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/files", () => ({
  getDirectorySize: vi.fn(),
  getUserUploadsDirectory: vi.fn(),
  safePathJoin: vi.fn(),
  unsortedFilePath: vi.fn(),
  writeBytesIfPossible: vi.fn(),
}))
vi.mock("@/models/files", () => ({ createFile: vi.fn(), deleteFile: vi.fn(), readFileBytes: vi.fn() }))
vi.mock("@/models/users", () => ({ updateUser: vi.fn() }))
vi.mock("fs/promises", () => ({ readFile: vi.fn() }))

import { getDirectorySize, getUserUploadsDirectory, safePathJoin, unsortedFilePath } from "@/lib/files"
import { createFile, deleteFile, readFileBytes } from "@/models/files"
import { splitFileIntoReceipts } from "@/models/receipt-split"
import { updateUser } from "@/models/users"
import type { File, User } from "@/prisma/client"

const user = { id: "company", email: "company@ef.test" } as User
const file = {
  id: "original",
  filename: "receipts.jpg",
  path: "unsorted/original.jpg",
  mimetype: "image/jpeg",
  metadata: { size: 10 },
  submittedById: "cardholder",
} as unknown as File
const receipts = [
  { merchant: "Cafe", total: 500 },
  { merchant: "Taxi", total: 2300 },
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getUserUploadsDirectory).mockReturnValue("/uploads")
  vi.mocked(safePathJoin).mockImplementation((...parts: string[]) => parts.join("/"))
  vi.mocked(unsortedFilePath).mockImplementation((id: string, name: string) => `unsorted/${id}${name.slice(name.lastIndexOf("."))}`)
  vi.mocked(readFileBytes).mockResolvedValue(Buffer.from("image"))
  vi.mocked(getDirectorySize).mockResolvedValue(123)
})

describe("splitFileIntoReceipts", () => {
  it("creates one entry per receipt, keeps the uploader, then removes the original", async () => {
    const count = await splitFileIntoReceipts(user, file, receipts)

    expect(count).toBe(2)
    expect(createFile).toHaveBeenCalledTimes(2)
    const [, first] = vi.mocked(createFile).mock.calls[0]
    expect(first).toMatchObject({
      filename: "receipts-receipt-1.jpg",
      mimetype: "image/jpeg",
      isSplitted: true,
      cachedParseResult: receipts[0],
      submittedById: "cardholder",
    })
    expect(vi.mocked(createFile).mock.calls[1][1]).toMatchObject({
      filename: "receipts-receipt-2.jpg",
      cachedParseResult: receipts[1],
    })
    expect(deleteFile).toHaveBeenCalledTimes(1)
    expect(deleteFile).toHaveBeenCalledWith("original", "company")
    expect(updateUser).toHaveBeenCalledWith("company", { storageUsed: 123 })
  })

  it("leaves nothing behind when an entry cannot be created", async () => {
    vi.mocked(createFile).mockResolvedValueOnce({} as never).mockRejectedValueOnce(new Error("disk full"))

    await expect(splitFileIntoReceipts(user, file, receipts)).rejects.toThrow("disk full")

    // The first new entry is cleaned up, and the original is never deleted.
    expect(deleteFile).toHaveBeenCalledTimes(1)
    expect(deleteFile).not.toHaveBeenCalledWith("original", "company")
  })

  it("still reports the split when the storage figure cannot be updated", async () => {
    vi.mocked(getDirectorySize).mockRejectedValue(new Error("read only"))
    vi.spyOn(console, "error").mockImplementation(() => {})

    await expect(splitFileIntoReceipts(user, file, receipts)).resolves.toBe(2)
    expect(deleteFile).toHaveBeenCalledWith("original", "company")
  })
})
