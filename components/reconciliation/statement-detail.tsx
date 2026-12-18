"use client"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  completionPercent,
  groupLevel,
  levelFor,
  monthLabel,
  type Group,
  type Thresholds,
} from "@/lib/reconciliation"
import { markChargePendingAction } from "@/app/(app)/sap/queue-actions"
import { chargeNeedsReceipt, noReceiptLabel } from "@/lib/no-receipt"
import { cn, formatCurrency } from "@/lib/utils"
import type { DetailLine, GroupDetail } from "@/models/reconciliation"
import { useState, useTransition } from "react"
import { CompletionBar, LEVEL_TEXT, LevelDot } from "./status"

export type DetailState = GroupDetail | "error" | undefined

function cardEnding(card: string) {
  const digits = card.replace(/\D/g, "")
  return digits ? `\u2022\u2022${digits.slice(-4)}` : ""
}

function openCharge(line: DetailLine) {
  return chargeNeedsReceipt({
    kind: "purchase",
    transactionId: line.hasReceipt ? "attached" : null,
    noReceiptReason: line.noReceiptReason,
    receiptPending: line.receiptPending,
  })
}

function completedWithoutReceipt(line: DetailLine) {
  return Boolean(line.noReceiptReason) && !line.receiptPending
}

function MarkPendingButton({ lineId, onDone }: { lineId: string; onDone: () => void }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setError(null)
          start(async () => {
            const result = await markChargePendingAction(lineId)
            if (!result.success) {
              setError(result.error)
              return
            }
            onDone()
          })
        }}
      >
        {pending ? "Saving" : "Mark pending"}
      </Button>
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
    </span>
  )
}

function day(value: string | null) {
  if (!value) return "No date"
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-AU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}

export function StatementDetail({
  group,
  thresholds,
  detail,
  onRetry,
}: {
  group: Group
  thresholds: Thresholds
  detail: DetailState
  onRetry: () => void
}) {
  const [choice, setChoice] = useState<"missing" | "all" | null>(null)

  // Once the lines are matched the counts come from them, so the colour is never older than the table below.
  const ready = detail && detail !== "error" ? detail : null
  const purchases = ready ? ready.purchases : group.purchases
  const missing = ready ? ready.missing : group.missing
  const level = levelFor(purchases, missing, thresholds)
  const percent = completionPercent(purchases, missing)
  const filter = choice ?? (missing > 0 ? "missing" : "all")
  const lines = ready ? (filter === "missing" ? ready.lines.filter(openCharge) : ready.lines) : []
  const waived = ready ? ready.lines.filter(completedWithoutReceipt).length : 0
  const multiple = group.statementIds.length > 1
  const attached = purchases - missing
  const receiptsHref = `/sap/export-receipts?ids=${encodeURIComponent(group.statementIds.join(","))}${
    group.month ? `&month=${encodeURIComponent(group.month)}` : ""
  }`

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <LevelDot level={groupLevel({ purchases, missing }, thresholds)} className="mt-1.5 size-3" />
        <div>
          <h3 className="text-lg font-semibold leading-tight">{group.employeeName}</h3>
          <p className="text-sm text-muted-foreground">
            {[monthLabel(group.month), ...group.cards.map(cardEnding).filter(Boolean).map((card) => `card ${card}`)].join(", ")}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <div className={cn("text-2xl font-semibold", LEVEL_TEXT[level])}>{percent}%</div>
            <div className="text-xs text-muted-foreground">receipts attached</div>
          </div>
          <div>
            <div className="text-2xl font-semibold">
              {missing}/{purchases}
            </div>
            <div className="text-xs text-muted-foreground">missing receipts</div>
          </div>
        </div>
        <CompletionBar percent={percent} level={level} />
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {group.statementIds.map((id, index) => (
            <Button key={id} asChild>
              {/* A plain link: the route builds the workbook, so it must not be prefetched. */}
              <a href={`/sap/${id}`}>
                {multiple ? `Export for SAP, ${cardEnding(group.cards[index]) || `statement ${index + 1}`}` : "Export for SAP"}
              </a>
            </Button>
          ))}
          {attached > 0 ? (
            <Button variant="outline" asChild>
              {/* Same plain-link pattern: the route builds a zip of receipt PDFs. */}
              <a href={receiptsHref}>Export Receipts</a>
            </Button>
          ) : (
            <Button variant="outline" disabled>
              Export Receipts
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {missing === 0
            ? waived > 0
              ? "Every charge has a receipt or was marked as not needing one. Mark pending asks the cardholder to find the receipt."
              : "All receipts are attached."
            : `${missing} unmatched purchase${missing === 1 ? "" : "s"} will be highlighted in the sheet. Export is unlocked for testing.`}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex gap-1">
          <Button size="sm" variant={filter === "missing" ? "secondary" : "ghost"} onClick={() => setChoice("missing")}>
            Missing ({missing})
          </Button>
          <Button size="sm" variant={filter === "all" ? "secondary" : "ghost"} onClick={() => setChoice("all")}>
            All ({purchases})
          </Button>
        </div>

        {detail === undefined ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
        ) : detail === "error" ? (
          <div className="flex items-center gap-3 rounded-md border border-destructive/40 p-3 text-sm">
            <span className="flex-1">The transactions could not be loaded.</span>
            <Button size="sm" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : lines.length === 0 ? (
          <p className="rounded-md border p-3 text-sm text-muted-foreground">No missing receipts on this statement.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Merchant</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Receipt</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((line) => {
                  const completed = completedWithoutReceipt(line)
                  const struck = completed ? "line-through" : undefined
                  return (
                  <TableRow key={line.id} className={openCharge(line) ? "bg-red-50" : undefined}>
                    <TableCell className={cn("whitespace-nowrap", struck)}>{day(line.postedOn)}</TableCell>
                    <TableCell className={struck}>{line.narrative}</TableCell>
                    <TableCell className={cn("text-right whitespace-nowrap", struck)}>
                      {formatCurrency(line.amountCents, "AUD")}
                    </TableCell>
                    <TableCell>
                      {completed ? (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span className="text-muted-foreground line-through">
                            Completed, No receipt: {noReceiptLabel(line.noReceiptReason)}
                            {line.noReceiptNote ? ` (${line.noReceiptNote})` : ""}
                          </span>
                          <MarkPendingButton lineId={line.id} onDone={onRetry} />
                        </span>
                      ) : line.hasReceipt && !line.receiptPending ? (
                        <span className="text-muted-foreground">Attached</span>
                      ) : (
                        <span className="font-medium text-red-600">Missing</span>
                      )}
                    </TableCell>
                  </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  )
}
