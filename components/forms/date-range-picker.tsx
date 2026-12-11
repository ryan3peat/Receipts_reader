"use client"

import {
  endOfMonth,
  endOfQuarter,
  endOfYear,
  format,
  isSameDay,
  parse,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  subMonths,
  subQuarters,
} from "date-fns"
import { useMemo, useState } from "react"
import type { DateRange } from "react-day-picker"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export type DateRangePresetCode =
  | "current-month"
  | "last-month"
  | "last-quarter"
  | "this-quarter"
  | "this-year"
  | "all-time"

type Preset = {
  code: DateRangePresetCode
  label: string
  range: () => DateRange
}

const PRESETS: Preset[] = [
  {
    code: "current-month",
    label: "Current Month",
    range: () => {
      const now = new Date()
      return { from: startOfMonth(now), to: endOfMonth(now) }
    },
  },
  {
    code: "last-month",
    label: "Last Month",
    range: () => {
      const month = subMonths(new Date(), 1)
      return { from: startOfMonth(month), to: endOfMonth(month) }
    },
  },
  {
    code: "last-quarter",
    label: "Last Quarter",
    range: () => {
      const quarter = subQuarters(new Date(), 1)
      return { from: startOfQuarter(quarter), to: endOfQuarter(quarter) }
    },
  },
  {
    code: "this-quarter",
    label: "This Quarter",
    range: () => {
      const now = new Date()
      return { from: startOfQuarter(now), to: endOfQuarter(now) }
    },
  },
  {
    code: "this-year",
    label: "This Year",
    range: () => {
      const now = new Date()
      return { from: startOfYear(now), to: endOfYear(now) }
    },
  },
  {
    code: "all-time",
    label: "All Time",
    range: () => ({ from: undefined, to: undefined }),
  },
]

function dayKey(date: Date | undefined) {
  return date ? format(date, "yyyy-MM-dd") : ""
}

function parseFilterDate(value: string | Date | undefined): Date | undefined {
  if (!value) return undefined
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parse(value, "yyyy-MM-dd", new Date())
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

function rangesMatch(a: DateRange | undefined, b: DateRange | undefined) {
  if (!a?.from && !b?.from && !a?.to && !b?.to) return true
  if (!a?.from || !b?.from || !a?.to || !b?.to) return false
  return isSameDay(a.from, b.from) && isSameDay(a.to, b.to)
}

function presetFromDate(defaultDate?: DateRange, fallback: DateRangePresetCode = "all-time"): DateRangePresetCode {
  if (!defaultDate?.from && !defaultDate?.to) return "all-time"
  const match = PRESETS.find((preset) => preset.code !== "all-time" && rangesMatch(defaultDate, preset.range()))
  return match?.code ?? fallback
}

export function DateRangePicker({
  defaultDate,
  defaultRange = "all-time",
  onChange,
}: {
  defaultDate?: DateRange
  defaultRange?: string
  onChange?: (date: DateRange | undefined) => void
}) {
  const initialDate: DateRange | undefined = useMemo(
    () => ({
      from: parseFilterDate(defaultDate?.from),
      to: parseFilterDate(defaultDate?.to),
    }),
    // Only seed from the first props; controlled updates go through onChange + parent filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const fallback = (PRESETS.some((preset) => preset.code === defaultRange) ? defaultRange : "all-time") as DateRangePresetCode
  const [selected, setSelected] = useState<DateRangePresetCode>(() => presetFromDate(initialDate, fallback))

  const selectedPreset = PRESETS.find((preset) => preset.code === selected) ?? PRESETS[PRESETS.length - 1]
  const activeRange = selected === "all-time" ? undefined : selectedPreset.range()
  const summary =
    selected === "all-time"
      ? "All Time"
      : activeRange?.from && activeRange.to
        ? `${selectedPreset.label} (${format(activeRange.from, "dd MMM yyyy")} - ${format(activeRange.to, "dd MMM yyyy")})`
        : selectedPreset.label

  return (
    <Select
      value={selected}
      onValueChange={(value) => {
        const code = value as DateRangePresetCode
        const preset = PRESETS.find((item) => item.code === code)
        if (!preset) return
        const next = preset.range()
        setSelected(code)
        onChange?.(code === "all-time" ? { from: undefined, to: undefined } : next)
      }}
    >
      <SelectTrigger className="w-auto min-w-[220px]" title={summary}>
        <SelectValue placeholder="Select time range">{selectedPreset.label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {PRESETS.map((preset) => {
          const range = preset.range()
          const detail =
            preset.code === "all-time"
              ? "No date filter"
              : `${format(range.from!, "dd MMM yyyy")} - ${format(range.to!, "dd MMM yyyy")}`
          return (
            <SelectItem key={preset.code} value={preset.code} textValue={preset.label}>
              <span className="flex flex-col items-start gap-0.5 py-0.5">
                <span className="font-medium">{preset.label}</span>
                <span className="text-xs text-muted-foreground">{detail}</span>
              </span>
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}

/** Format a picked range for URL / export filters in local calendar dates. */
export function formatDateRangeFilter(date: DateRange | undefined) {
  return {
    dateFrom: date?.from ? dayKey(date.from) : undefined,
    dateTo: date?.to ? dayKey(date.to) : undefined,
  }
}
