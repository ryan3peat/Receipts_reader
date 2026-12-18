"use client"

import { Input } from "@/components/ui/input"
import { DOCUMENT_KINDS, documentKindLabel, normalizeDocumentKind } from "@/lib/document-kind"
import { NO_RECEIPT_LABELS, NO_RECEIPT_REASONS, type NoReceiptReason } from "@/lib/no-receipt"
import { useEffect, useState } from "react"

const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"

export function DocumentClassField({
  documentKind,
  reason,
  note,
}: {
  documentKind: unknown
  reason?: unknown
  note?: unknown
}) {
  const [kind, setKind] = useState(() => normalizeDocumentKind(documentKind) ?? "")
  const [pickedReason, setPickedReason] = useState(typeof reason === "string" ? reason : "")
  const [typedNote, setTypedNote] = useState(typeof note === "string" ? note : "")

  useEffect(() => {
    setKind(normalizeDocumentKind(documentKind) ?? "")
  }, [documentKind])

  useEffect(() => {
    setPickedReason(typeof reason === "string" ? reason : "")
    setTypedNote(typeof note === "string" ? note : "")
  }, [reason, note])

  const noReceipt = kind === "no_receipt"

  return (
    <div className="space-y-2">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Document</span>
        <select className={selectClass} value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">Not detected</option>
          {DOCUMENT_KINDS.map((item) => (
            <option key={item} value={item}>
              {documentKindLabel(item)}
            </option>
          ))}
        </select>
      </label>
      {noReceipt && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="text-sm font-medium">Reason</span>
            <select
              className={selectClass}
              value={pickedReason}
              onChange={(event) => setPickedReason(event.target.value)}
            >
              <option value="">Choose a reason</option>
              {NO_RECEIPT_REASONS.map((item) => (
                <option key={item} value={item}>
                  {NO_RECEIPT_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          {pickedReason === "other" && (
            <label className="flex flex-[2] flex-col gap-1">
              <span className="text-sm font-medium">Other reason</span>
              <Input
                value={typedNote}
                maxLength={200}
                placeholder="Type the reason"
                onChange={(event) => setTypedNote(event.target.value)}
              />
            </label>
          )}
        </div>
      )}
      <input type="hidden" name="documentKind" value={kind} />
      <input type="hidden" name="noReceiptReason" value={noReceipt ? pickedReason : ""} />
      <input
        type="hidden"
        name="noReceiptNote"
        value={noReceipt && (pickedReason as NoReceiptReason | "") === "other" ? typedNote : ""}
      />
    </div>
  )
}
