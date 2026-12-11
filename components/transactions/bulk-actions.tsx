"use client"

import { bulkDeleteTransactionsAction, bulkSetTransactionStatusAction } from "@/app/(app)/transactions/actions"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  MANUAL_TRANSACTION_STATUSES,
  TRANSACTION_STATUS_LABELS,
  type ManualTransactionStatus,
} from "@/lib/transaction-status"
import { ListChecks, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

interface BulkActionsMenuProps {
  selectedIds: string[]
  canSetStatus?: boolean
  onActionComplete?: () => void
}

export function BulkActionsMenu({ selectedIds, canSetStatus = false, onActionComplete }: BulkActionsMenuProps) {
  const [isLoading, setIsLoading] = useState(false)

  const handleDelete = async () => {
    const confirmMessage =
      "Are you sure you want to delete these transactions and all their files? This action cannot be undone."
    if (!confirm(confirmMessage)) return

    try {
      setIsLoading(true)
      const result = await bulkDeleteTransactionsAction(selectedIds)
      if (!result.success) {
        throw new Error(result.error)
      }
      onActionComplete?.()
    } catch (error) {
      console.error("Failed to delete transactions:", error)
      alert(`Failed to delete transactions: ${error}`)
    } finally {
      setIsLoading(false)
    }
  }

  const handleStatus = async (status: ManualTransactionStatus) => {
    try {
      setIsLoading(true)
      const result = await bulkSetTransactionStatusAction(selectedIds, status)
      if (!result.success) {
        throw new Error(result.error)
      }
      const label = TRANSACTION_STATUS_LABELS[status]
      toast.success(
        result.skipped
          ? `Marked ${result.count} as ${label}. ${result.skipped} already exported and left unchanged.`
          : `Marked ${result.count} as ${label}.`
      )
      onActionComplete?.()
    } catch (error) {
      console.error("Failed to update status:", error)
      toast.error(`Failed to update status: ${error instanceof Error ? error.message : error}`)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="fixed bottom-20 right-4 z-50 flex flex-col items-stretch gap-2 md:bottom-4 md:flex-row">
      {canSetStatus && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2" disabled={isLoading}>
              <ListChecks className="h-4 w-4" />
              Set status ({selectedIds.length})
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {MANUAL_TRANSACTION_STATUSES.map((status) => (
              <DropdownMenuItem key={status} onClick={() => handleStatus(status)}>
                {TRANSACTION_STATUS_LABELS[status]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button variant="destructive" className="min-w-48 gap-2" disabled={isLoading} onClick={handleDelete}>
        <Trash2 className="h-4 w-4" />
        Delete {selectedIds.length} transactions
      </Button>
    </div>
  )
}
