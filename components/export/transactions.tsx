"use client"

import { DateRangePicker, formatDateRangeFilter } from "@/components/forms/date-range-picker"
import { FormSelectCategory } from "@/components/forms/select-category"
import { FormSelectProject } from "@/components/forms/select-project"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { useDownload } from "@/hooks/use-download"
import { useProgress } from "@/hooks/use-progress"
import { useTransactionFilters } from "@/hooks/use-transaction-filters"
import { TRANSACTION_STATUSES, TRANSACTION_STATUS_LABELS } from "@/lib/transaction-status"
import { Category, Field, Project } from "@/prisma/client"
import { useEffect, useState } from "react"

const deselectedFields = ["text"]

type ExportFilterState = {
  search: string
  dateFrom: string
  dateTo: string
  ordering: string
  categoryCode: string
  projectCode: string
  submittedById: string
  status: string
}

export function ExportTransactionsDialog({
  fields,
  categories,
  projects,
  people,
  total,
  children,
}: {
  fields: Field[]
  categories: Category[]
  projects: Project[]
  people: { id: string; name: string; email: string }[]
  total: number
  children: React.ReactNode
}) {
  const [pageFilters] = useTransactionFilters()
  const [open, setOpen] = useState(false)
  const [exportFilters, setExportFilters] = useState<ExportFilterState>(() => ({
    search: pageFilters.search || "",
    dateFrom: pageFilters.dateFrom || "",
    dateTo: pageFilters.dateTo || "",
    ordering: pageFilters.ordering || "",
    categoryCode: pageFilters.categoryCode || "",
    projectCode: pageFilters.projectCode || "",
    submittedById: pageFilters.submittedById || "",
    status: pageFilters.status || "",
  }))
  const [exportFields, setExportFields] = useState<string[]>(
    fields.map((field) => (deselectedFields.includes(field.code) ? "" : field.code))
  )
  const [includeAttachments, setIncludeAttachments] = useState(false)
  const { isLoading, startProgress, stopProgress, progress } = useProgress({
    onError: (error) => {
      console.error("Export progress error:", error)
    },
  })

  const { download, isDownloading } = useDownload({
    onError: (error) => {
      console.error("Download error:", error)
    },
  })

  useEffect(() => {
    if (!open) return
    setExportFilters({
      search: pageFilters.search || "",
      dateFrom: pageFilters.dateFrom || "",
      dateTo: pageFilters.dateTo || "",
      ordering: pageFilters.ordering || "",
      categoryCode: pageFilters.categoryCode || "",
      projectCode: pageFilters.projectCode || "",
      submittedById: pageFilters.submittedById || "",
      status: pageFilters.status || "",
    })
  }, [open, pageFilters])

  const busy = isLoading || isDownloading
  const progressLabel =
    progress?.total && progress.total > 0
      ? includeAttachments
        ? `Archiving ${progress.current}/${progress.total} files`
        : `Exporting ${progress.current}/${progress.total}`
      : includeAttachments
        ? "Preparing zip archive..."
        : "Preparing CSV..."

  const handleSubmit = async () => {
    let progressId: string | null = null
    try {
      progressId = await startProgress("transactions-export")

      const exportUrl = `/export/transactions?${new URLSearchParams({
        search: exportFilters.search || "",
        dateFrom: exportFilters.dateFrom || "",
        dateTo: exportFilters.dateTo || "",
        ordering: exportFilters.ordering || "",
        categoryCode: exportFilters.categoryCode || "",
        projectCode: exportFilters.projectCode || "",
        submittedById: exportFilters.submittedById || "",
        status: exportFilters.status || "",
        fields: exportFields.filter(Boolean).join(","),
        includeAttachments: includeAttachments.toString(),
        progressId: progressId || "",
      }).toString()}`

      await download(exportUrl, includeAttachments ? "transactions.zip" : "transactions.csv")
    } catch (error) {
      console.error("Failed to start export:", error)
    } finally {
      stopProgress()
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{children}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">Export Transactions</DialogTitle>
          <DialogDescription>
            Choose a time range and filters, then export a CSV
            {includeAttachments ? " zip with attachments" : ""}. The page list shows {total} transactions with the
            current page filters.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-4">
            {exportFilters.search && (
              <div className="flex flex-row items-center gap-2">
                <span className="text-sm font-medium">Search query:</span>
                <span className="text-sm">{exportFilters.search}</span>
              </div>
            )}

            <div className="flex flex-row flex-wrap items-center gap-2">
              <span className="text-sm font-medium">Time range:</span>
              <DateRangePicker
                key={`${exportFilters.dateFrom}:${exportFilters.dateTo}:${open}`}
                defaultDate={{
                  from: exportFilters.dateFrom ? new Date(`${exportFilters.dateFrom}T12:00:00`) : undefined,
                  to: exportFilters.dateTo ? new Date(`${exportFilters.dateTo}T12:00:00`) : undefined,
                }}
                defaultRange="all-time"
                onChange={(date) => {
                  const next = formatDateRangeFilter(date)
                  setExportFilters((prev) => ({
                    ...prev,
                    dateFrom: next.dateFrom || "",
                    dateTo: next.dateTo || "",
                  }))
                }}
              />
            </div>

            <div className="flex flex-row flex-wrap items-center gap-2">
              <span className="text-sm font-medium">Employee:</span>
              <Select
                value={exportFilters.submittedById || "all"}
                onValueChange={(value) =>
                  setExportFilters((prev) => ({ ...prev, submittedById: value === "all" ? "" : value }))
                }
              >
                <SelectTrigger className="w-48">
                  <SelectValue placeholder="Everyone" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Everyone</SelectItem>
                  {people.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.name || person.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-sm font-medium">Status:</span>
              <Select
                value={exportFilters.status || "all"}
                onValueChange={(value) =>
                  setExportFilters((prev) => ({ ...prev, status: value === "all" ? "" : value }))
                }
              >
                <SelectTrigger className="w-40">
                  <SelectValue placeholder="Any status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any status</SelectItem>
                  {TRANSACTION_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {TRANSACTION_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-row items-center gap-2">
              <FormSelectCategory
                title="Category"
                name="category"
                categories={categories}
                value={exportFilters.categoryCode}
                onValueChange={(value) => setExportFilters((prev) => ({ ...prev, categoryCode: value }))}
                placeholder="All Categories"
                emptyValue="All Categories"
              />

              <FormSelectProject
                title="Project"
                name="project"
                projects={projects}
                value={exportFilters.projectCode}
                onValueChange={(value) => setExportFilters((prev) => ({ ...prev, projectCode: value }))}
                placeholder="All Projects"
                emptyValue="All Projects"
              />
            </div>
          </div>

          <Separator />

          <div className="text-lg font-bold">Fields to be included in CSV</div>

          <div className="grid grid-cols-2 gap-2">
            {fields.map((field) => (
              <div key={field.code} className="inline-flex gap-2">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    name={field.code}
                    checked={exportFields.includes(field.code)}
                    onChange={(e) =>
                      setExportFields(
                        e.target.checked ? [...exportFields, field.code] : exportFields.filter((f) => f !== field.code)
                      )
                    }
                  />
                  <span>{field.name}</span>
                </label>
              </div>
            ))}
          </div>
          <Separator />
          <div>
            <label className="flex items-center gap-3 text-lg">
              <input
                type="checkbox"
                name="attachments"
                className="h-[20px] w-[20px]"
                checked={includeAttachments}
                onChange={(e) => setIncludeAttachments(e.target.checked)}
              />
              <span className="flex flex-col">
                <span className="font-medium">Include attached files</span>
                <span className="text-sm text-muted-foreground">
                  Creates a zip archive. Leave off for a fast CSV-only export.
                </span>
              </span>
            </label>
          </div>
        </div>
        <DialogFooter className="sm:justify-end">
          <Button type="button" onClick={handleSubmit} disabled={busy}>
            {busy ? progressLabel : includeAttachments ? "Export ZIP" : "Export CSV"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
