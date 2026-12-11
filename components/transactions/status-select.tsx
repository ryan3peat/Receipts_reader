"use client"

import { bulkSetTransactionStatusAction } from "@/app/(app)/transactions/actions"
import { StatusBadge } from "@/components/transactions/status-badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  MANUAL_TRANSACTION_STATUSES,
  TRANSACTION_STATUS_LABELS,
  toTransactionStatus,
  type ManualTransactionStatus,
  type TransactionStatus,
} from "@/lib/transaction-status"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

export function TransactionStatusSelect({
  transactionId,
  status,
}: {
  transactionId: string
  status: string | null | undefined
}) {
  const router = useRouter()
  const value = toTransactionStatus(status)
  const [pending, setPending] = useState(false)

  // Exported is system-set; show a badge only.
  if (value === "exported") {
    return <StatusBadge status={value} />
  }

  const handleChange = async (next: string) => {
    if (next === value) return
    try {
      setPending(true)
      const result = await bulkSetTransactionStatusAction([transactionId], next)
      if (!result.success) throw new Error(result.error)
      if (result.skipped) {
        toast.error("Exported transactions cannot be changed by hand.")
      } else {
        toast.success(`Status set to ${TRANSACTION_STATUS_LABELS[next as TransactionStatus]}.`)
      }
      router.refresh()
    } catch (error) {
      toast.error(`Failed to update status: ${error instanceof Error ? error.message : error}`)
    } finally {
      setPending(false)
    }
  }

  return (
    <Select value={value} onValueChange={handleChange} disabled={pending}>
      <SelectTrigger
        className="h-8 w-[132px]"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent onClick={(event) => event.stopPropagation()}>
        {MANUAL_TRANSACTION_STATUSES.map((option: ManualTransactionStatus) => (
          <SelectItem key={option} value={option}>
            {TRANSACTION_STATUS_LABELS[option]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
