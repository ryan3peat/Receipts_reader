"use client"

import { BulkActionsMenu } from "@/components/transactions/bulk-actions"
import { DocumentKindTag } from "@/components/transactions/document-kind-tag"
import { noReceiptFromExtra } from "@/lib/no-receipt"
import { TransactionsPendingSurface, useTransactionsPush } from "@/components/transactions/nav-pending"
import { TransactionStatusSelect } from "@/components/transactions/status-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { netAmountAfterGstCents } from "@/lib/sap"
import { OWNER_FIELD_CODES } from "@/models/defaults-data"
import { calcNetTotalPerCurrency, calcTotalPerCurrency, isTransactionIncomplete } from "@/lib/stats"
import { cn, formatCurrency } from "@/lib/utils"
import { Category, Field, Project, Transaction } from "@/prisma/client"
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core"
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable"
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, File } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"

type PersonRef = { name: string; email: string } | null

type TransactionWithRelations = Transaction & {
  project?: Project
  category?: Category
  submittedBy?: PersonRef
  ccUser?: PersonRef
}

const personName = (person: PersonRef | undefined) => person?.name || person?.email || ""

type FieldRenderer = {
  name: string
  code: string
  classes?: string
  sortable: boolean
  formatValue?: (transaction: TransactionWithRelations) => React.ReactNode
  footerValue?: (transactions: Transaction[]) => React.ReactNode
}

type FieldWithRenderer = Field & {
  renderer: FieldRenderer
}

export const standardFieldRenderers: Record<string, FieldRenderer> = {
  name: {
    name: "Name",
    code: "name",
    classes: "font-medium min-w-[120px] max-w-[300px] overflow-hidden",
    sortable: true,
  },
  merchant: {
    name: "Merchant",
    code: "merchant",
    classes: "min-w-[120px] max-w-[250px] overflow-hidden",
    sortable: true,
  },
  issuedAt: {
    name: "Transaction Date",
    code: "issuedAt",
    classes: "min-w-[100px]",
    sortable: true,
    formatValue: (transaction: Transaction) =>
      transaction.issuedAt ? transaction.issuedAt.toISOString().slice(0, 10) : "",
  },
  uploadedAt: {
    name: "Upload Date",
    code: "uploadedAt",
    classes: "min-w-[100px]",
    sortable: true,
    formatValue: (transaction: Transaction) =>
      transaction.createdAt ? transaction.createdAt.toISOString().slice(0, 10) : "",
  },
  projectCode: {
    name: "Project",
    code: "projectCode",
    sortable: true,
    formatValue: (transaction: Transaction & { project?: Project }) =>
      transaction.projectCode ? (
        <Badge className="whitespace-nowrap" style={{ backgroundColor: transaction.project?.color }}>
          {transaction.project?.name || ""}
        </Badge>
      ) : (
        "-"
      ),
  },
  categoryCode: {
    name: "GL Code",
    code: "categoryCode",
    sortable: true,
    formatValue: (transaction: Transaction & { category?: Category }) =>
      transaction.categoryCode ? (
        <Badge className="whitespace-nowrap" style={{ backgroundColor: transaction.category?.color }}>
          {transaction.categoryCode}
          {transaction.category?.name ? ` ${transaction.category.name}` : ""}
        </Badge>
      ) : (
        "-"
      ),
  },
  files: {
    name: "Files",
    code: "files",
    sortable: false,
    formatValue: (transaction: Transaction) => (
      <div className="flex items-center gap-2 text-sm">
        <File className="w-4 h-4" />
        {(transaction.files as string[]).length}
      </div>
    ),
  },
  total: {
    name: "Total",
    code: "total",
    classes: "text-right",
    sortable: true,
    formatValue: (transaction: Transaction) => (
      <div className="text-right text-lg">
        <div
          className={cn(
            { income: "text-green-500", expense: "text-red-500", other: "text-black" }[transaction.type || "other"],
            "flex flex-col justify-end"
          )}
        >
          <span>
            {transaction.total && transaction.currencyCode
              ? formatCurrency(transaction.total, transaction.currencyCode)
              : transaction.total}
          </span>
          {transaction.convertedTotal &&
            transaction.convertedCurrencyCode &&
            transaction.convertedCurrencyCode !== transaction.currencyCode && (
              <span className="text-sm -mt-1">
                ({formatCurrency(transaction.convertedTotal, transaction.convertedCurrencyCode)})
              </span>
            )}
        </div>
      </div>
    ),
    footerValue: (transactions: Transaction[]) => {
      const netTotalPerCurrency = calcNetTotalPerCurrency(transactions)

      // Isolate only the income to calculate accurate turnover and then Calculate the final turnover.
      const turnoverPerCurrency = calcTotalPerCurrency(
        transactions.filter((transaction) => transaction.type === "income")
      )

      return (
        <div className="flex flex-col gap-3 text-right">
          <dl className="space-y-1">
            <dt className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Net Total</dt>
            {Object.entries(netTotalPerCurrency).map(([currency, total]) => (
              <dd
                key={`net-${currency}`}
                className={cn("text-sm first:text-base font-medium", total >= 0 ? "text-green-600" : "text-red-600")}
              >
                {formatCurrency(total, currency)}
              </dd>
            ))}
          </dl>
          <dl className="space-y-1">
            <dt className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Turnover</dt>
            {Object.entries(turnoverPerCurrency).map(([currency, total]) => (
              <dd key={`turnover-${currency}`} className="text-sm text-muted-foreground">
                {formatCurrency(total, currency)}
              </dd>
            ))}
          </dl>
        </div>
      )
    },
  },
  convertedTotal: {
    name: "Converted Total",
    code: "convertedTotal",
    classes: "text-right",
    sortable: true,
    formatValue: (transaction: Transaction) => (
      <div
        className={cn(
          { income: "text-green-500", expense: "text-red-500", other: "text-black" }[transaction.type || "other"],
          "flex flex-col justify-end text-right text-lg"
        )}
      >
        {transaction.convertedTotal && transaction.convertedCurrencyCode
          ? formatCurrency(transaction.convertedTotal, transaction.convertedCurrencyCode)
          : transaction.convertedTotal}
      </div>
    ),
  },
  currencyCode: {
    name: "Currency",
    code: "currencyCode",
    classes: "text-right",
    sortable: true,
  },
  documentKind: {
    name: "Document",
    code: "documentKind",
    classes: "whitespace-nowrap",
    sortable: false,
    formatValue: (transaction: Transaction) => {
      const extra = transaction.extra
      const value =
        extra && typeof extra === "object" && !Array.isArray(extra)
          ? (extra as Record<string, unknown>).documentKind
          : undefined
      const marked = noReceiptFromExtra(extra)
      return <DocumentKindTag value={value} reason={marked.reason} note={marked.note} />
    },
  },
  netAmountAfterGst: {
    name: "Net Amount after GST",
    code: "netAmountAfterGst",
    classes: "text-right whitespace-nowrap",
    sortable: false,
    formatValue: (transaction: Transaction) => {
      const cents = netAmountAfterGstCents(transaction.total, transaction.extra)
      return (
        <div className="text-right">
          {transaction.currencyCode ? formatCurrency(cents, transaction.currencyCode) : (cents / 100).toFixed(2)}
        </div>
      )
    },
  },
  ccUser: {
    name: "CC User",
    code: "ccUser",
    classes: "whitespace-nowrap",
    sortable: false,
    formatValue: (transaction: TransactionWithRelations) => personName(transaction.ccUser),
  },
  submittedBy: {
    name: "Submitted By",
    code: "submittedBy",
    classes: "whitespace-nowrap",
    sortable: false,
    formatValue: (transaction: TransactionWithRelations) => personName(transaction.submittedBy),
  },
}

const getFieldRenderer = (field: Field): FieldRenderer => {
  if (standardFieldRenderers[field.code as keyof typeof standardFieldRenderers]) {
    return standardFieldRenderers[field.code as keyof typeof standardFieldRenderers]
  } else {
    return {
      name: field.name,
      code: field.code,
      classes: "",
      sortable: false,
    }
  }
}

/** A header the user can drag sideways to move its column. A plain click still sorts. */
function SortableHead({
  id,
  className,
  title,
  onClick,
  children,
}: {
  id: string
  className?: string
  title?: string
  onClick: () => void
  children: React.ReactNode
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <TableHead
      ref={setNodeRef}
      {...listeners}
      title={title}
      style={{
        transform: transform ? `translate3d(${Math.round(transform.x)}px, 0, 0)` : undefined,
        transition,
        position: isDragging ? "relative" : undefined,
        zIndex: isDragging ? 10 : undefined,
      }}
      className={cn(className, "cursor-grab select-none active:cursor-grabbing", isDragging && "bg-accent shadow-md")}
      onClick={onClick}
    >
      {children}
    </TableHead>
  )
}

export function TransactionList({
  transactions,
  fields = [],
  showOwners = false,
  showStatus = false,
  layoutKey = "default",
}: {
  transactions: TransactionWithRelations[]
  fields?: Field[]
  /** Accounts only: allows the CC User and Submitted By columns. */
  showOwners?: boolean
  showStatus?: boolean
  /** Whose column order this is. Each person keeps their own order in this browser. */
  layoutKey?: string
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const router = useRouter()
  const push = useTransactionsPush()
  const searchParams = useSearchParams()
  const tableScrollRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const [sorting, setSorting] = useState<{ field: string | null; direction: "asc" | "desc" | null }>(() => {
    const ordering = searchParams.get("ordering")
    if (!ordering) return { field: null, direction: null }
    const isDesc = ordering.startsWith("-")
    return {
      field: isDesc ? ordering.slice(1) : ordering,
      direction: isDesc ? "desc" : "asc",
    }
  })

  const visibleFields = useMemo(
    (): FieldWithRenderer[] =>
      fields
        .filter((field) => field.isVisibleInList && (showOwners || !OWNER_FIELD_CODES.has(field.code)))
        .map((field) => ({
          ...field,
          renderer: getFieldRenderer(field),
        })),
    [fields, showOwners]
  )

  // The saved order only decides where columns sit. Which columns show is still the Show Columns menu.
  const storageKey = `transactions-column-order:${layoutKey}`
  const [columnOrder, setColumnOrder] = useState<string[]>([])
  const justDragged = useRef(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]")
      setColumnOrder(Array.isArray(saved) ? saved.filter((code): code is string => typeof code === "string") : [])
    } catch {
      setColumnOrder([])
    }
  }, [storageKey])

  const orderedFields = useMemo((): FieldWithRenderer[] => {
    const byCode = new Map(visibleFields.map((field) => [field.code, field]))
    const placed = columnOrder.flatMap((code) => {
      const field = byCode.get(code)
      byCode.delete(code)
      return field ? [field] : []
    })
    // Columns without a saved place, such as newly shown ones, go after the placed ones in their usual order.
    return [...placed, ...visibleFields.filter((field) => byCode.has(field.code))]
  }, [visibleFields, columnOrder])

  const updateHorizontalScrollState = () => {
    const el = tableScrollRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 2)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
  }

  useEffect(() => {
    const el = tableScrollRef.current
    if (!el) return
    updateHorizontalScrollState()
    el.addEventListener("scroll", updateHorizontalScrollState, { passive: true })
    const resizeObserver = new ResizeObserver(updateHorizontalScrollState)
    resizeObserver.observe(el)
    return () => {
      el.removeEventListener("scroll", updateHorizontalScrollState)
      resizeObserver.disconnect()
    }
  }, [transactions, orderedFields.length, showStatus])

  const scrollHorizontally = (direction: "left" | "right") => {
    const el = tableScrollRef.current
    if (!el) return
    el.scrollBy({ left: direction === "left" ? -280 : 280, behavior: "smooth" })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    // The release can also register as a click on a header, which must not change the sorting.
    setTimeout(() => {
      justDragged.current = false
    }, 0)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const codes = orderedFields.map((field) => field.code)
    const next = arrayMove(codes, codes.indexOf(String(active.id)), codes.indexOf(String(over.id)))
    setColumnOrder(next)
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // Private browsing can block storage. The new order still applies until the page reloads.
    }
  }

  const toggleAllRows = () => {
    if (selectedIds.length === transactions.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(transactions.map((transaction) => transaction.id))
    }
  }

  const toggleOneRow = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id))
    } else {
      setSelectedIds([...selectedIds, id])
    }
  }

  const handleRowClick = (id: string) => {
    router.push(`/transactions/${id}`)
  }

  const handleSort = (field: string) => {
    let newDirection: "asc" | "desc" | null = "asc"

    if (sorting.field === field) {
      if (sorting.direction === "asc") newDirection = "desc"
      else if (sorting.direction === "desc") newDirection = null
    }

    setSorting({
      field: newDirection ? field : null,
      direction: newDirection,
    })
  }

  const renderFieldInTable = (transaction: Transaction, field: FieldWithRenderer): string | React.ReactNode => {
    if (field.renderer.formatValue) {
      return field.renderer.formatValue(transaction)
    }
    if (field.isExtra) {
      return transaction.extra?.[field.code as keyof typeof transaction.extra] ?? ""
    }
    return String(transaction[field.code as keyof Transaction] ?? "")
  }

  useEffect(() => {
    const nextOrdering =
      sorting.field && sorting.direction ? (sorting.direction === "desc" ? `-${sorting.field}` : sorting.field) : null
    const currentOrdering = searchParams.get("ordering") || null

    if (nextOrdering === currentOrdering) return

    const params = new URLSearchParams(searchParams.toString())
    if (nextOrdering) {
      params.set("ordering", nextOrdering)
    } else {
      params.delete("ordering")
    }

    const query = params.toString()
    push(query ? `/transactions?${query}` : "/transactions")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorting])

  const getSortIcon = (field: string) => {
    if (sorting.field !== field) return null
    return sorting.direction === "asc" ? (
      <ArrowUpIcon className="w-4 h-4 ml-1 inline" />
    ) : sorting.direction === "desc" ? (
      <ArrowDownIcon className="w-4 h-4 ml-1 inline" />
    ) : null
  }

  return (
    <TransactionsPendingSurface className="relative rounded-md border">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => {
          justDragged.current = true
        }}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          setTimeout(() => {
            justDragged.current = false
          }, 0)
        }}
      >
        <Table
          containerRef={tableScrollRef}
          // Fill the remaining viewport so the bordered table reaches the bottom of the window.
          containerClassName="h-[calc(100svh-16rem)] md:h-[calc(100svh-13rem)]"
        >
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[30px] select-none">
                <Checkbox checked={selectedIds.length === transactions.length} onCheckedChange={toggleAllRows} />
              </TableHead>
              {showStatus && <TableHead>Status</TableHead>}
              <SortableContext
                items={orderedFields.map((field) => field.code)}
                strategy={horizontalListSortingStrategy}
              >
                {orderedFields.map((field) => (
                  <SortableHead
                    key={field.code}
                    id={field.code}
                    title={field.renderer.sortable ? "Click to sort, drag to move" : "Drag to move"}
                    className={cn(field.renderer.classes, field.renderer.sortable && "hover:bg-accent")}
                    onClick={() => {
                      if (justDragged.current) return
                      if (field.renderer.sortable) handleSort(field.code)
                    }}
                  >
                    {field.name || field.renderer.name}
                    {field.renderer.sortable && getSortIcon(field.code)}
                  </SortableHead>
                ))}
              </SortableContext>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transactions.map((transaction) => (
              <TableRow
                key={transaction.id}
                className={cn(
                  isTransactionIncomplete(fields, transaction) && "bg-yellow-50",
                  selectedIds.includes(transaction.id) && "bg-muted",
                  "cursor-pointer hover:bg-muted/50"
                )}
                onClick={() => handleRowClick(transaction.id)}
              >
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    checked={selectedIds.includes(transaction.id)}
                    onCheckedChange={(checked) => {
                      if (checked !== "indeterminate") {
                        toggleOneRow({ stopPropagation: () => {} } as React.MouseEvent, transaction.id)
                      }
                    }}
                  />
                </TableCell>
                {showStatus && (
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <TransactionStatusSelect transactionId={transaction.id} status={transaction.status} />
                  </TableCell>
                )}
                {orderedFields.map((field) => (
                  <TableCell key={field.code} className={field.renderer.classes}>
                    {renderFieldInTable(transaction, field)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell></TableCell>
              {showStatus && <TableCell></TableCell>}
              {orderedFields.map((field) => (
                <TableCell key={field.code} className={field.renderer.classes}>
                  {field.renderer.footerValue ? field.renderer.footerValue(transactions) : ""}
                </TableCell>
              ))}
            </TableRow>
          </TableFooter>
        </Table>
      </DndContext>

      {(canScrollLeft || canScrollRight) && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-40 flex gap-2">
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="pointer-events-auto h-9 w-9 rounded-full border bg-background/95 shadow-md"
            disabled={!canScrollLeft}
            onClick={() => scrollHorizontally("left")}
            aria-label="Scroll table left"
          >
            <ArrowLeftIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="pointer-events-auto h-9 w-9 rounded-full border bg-background/95 shadow-md"
            disabled={!canScrollRight}
            onClick={() => scrollHorizontally("right")}
            aria-label="Scroll table right"
          >
            <ArrowRightIcon className="h-4 w-4" />
          </Button>
        </div>
      )}

      {selectedIds.length > 0 && (
        <BulkActionsMenu
          selectedIds={selectedIds}
          canSetStatus={showStatus}
          onActionComplete={() => setSelectedIds([])}
        />
      )}
    </TransactionsPendingSurface>
  )
}
