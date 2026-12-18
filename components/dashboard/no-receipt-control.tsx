"use client"

import { markNoReceiptAction } from "@/app/(app)/dashboard/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NO_RECEIPT_LABELS, NO_RECEIPT_REASONS, type NoReceiptReason } from "@/lib/no-receipt"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

export function NoReceiptControl({ lineId }: { lineId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<NoReceiptReason | "">("")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()

  const save = () => {
    setError("")
    startTransition(async () => {
      const result = await markNoReceiptAction(lineId, reason, note)
      if (!result.success) {
        setError(result.error || "Could not save that.")
        return
      }
      setOpen(false)
      router.refresh()
    })
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" className="bg-white" onClick={() => setOpen(true)}>
        No receipt
      </Button>
    )
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <select
        aria-label="Reason"
        className="h-8 rounded-md border border-input bg-white px-2 text-sm"
        value={reason}
        onChange={(event) => setReason(event.target.value as NoReceiptReason | "")}
        disabled={pending}
      >
        <option value="">Reason</option>
        {NO_RECEIPT_REASONS.map((item) => (
          <option key={item} value={item}>
            {NO_RECEIPT_LABELS[item]}
          </option>
        ))}
      </select>
      {reason === "other" && (
        <Input
          aria-label="Other reason"
          className="h-8 w-56 bg-white"
          placeholder="Type the reason"
          value={note}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
          disabled={pending}
        />
      )}
      <Button type="button" size="sm" onClick={save} disabled={pending || !reason}>
        {pending ? "Saving" : "Save"}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          setOpen(false)
          setError("")
        }}
        disabled={pending}
      >
        Cancel
      </Button>
      {error && <span className="text-sm text-red-700">{error}</span>}
    </div>
  )
}
