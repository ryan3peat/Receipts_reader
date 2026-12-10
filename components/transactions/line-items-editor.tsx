"use client"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { calculateGstFromLineItems, type LineItem, type SplitMode } from "@/lib/line-items"
import { formatCurrency } from "@/lib/utils"

const EMPTY_VALUE = "__none__"

export type LineItemsEditorProps = {
  items: LineItem[]
  currencyCode: string
  glOptions: { code: string; name: string }[]
  departments: { code: string; name: string }[]
  defaultDepartmentCode?: string
  defaultCategoryCode?: string
  canEditGst: boolean
  splitMode: SplitMode
  onSplitModeChange: (mode: SplitMode) => void
  onChange: (nextItems: LineItem[]) => void
}

export function LineItemsEditor({
  items,
  currencyCode,
  glOptions,
  departments,
  defaultDepartmentCode = "",
  defaultCategoryCode = "",
  canEditGst,
  splitMode,
  onSplitModeChange,
  onChange,
}: LineItemsEditorProps) {
  if (items.length === 0) return null

  const updateItem = (index: number, patch: Partial<LineItem>) => {
    const next = items.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    onChange(next)
  }

  const totalDollars = items.reduce((sum, item) => sum + (Number(item.total) || 0), 0)
  const gstDollars = calculateGstFromLineItems(items)
  const currency = currencyCode || "AUD"

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
          <Button
            type="button"
            size="sm"
            variant={splitMode === "percent" ? "default" : "ghost"}
            className="h-7 px-3 text-xs"
            onClick={() => onSplitModeChange("percent")}
          >
            Split whole bill by %
          </Button>
          <Button
            type="button"
            size="sm"
            variant={splitMode === "line_items" ? "default" : "ghost"}
            className="h-7 px-3 text-xs"
            onClick={() => onSplitModeChange("line_items")}
          >
            Split by line item
          </Button>
        </div>
        <span className="text-xs text-muted-foreground">
          {splitMode === "line_items"
            ? "Each line item posts to its selected GL code, department, and GST setting."
            : "Whole bill is apportioned by department percentages above."}
        </span>
      </div>

      {splitMode === "line_items" && (
      <div className="overflow-x-auto rounded-md border bg-background">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <th className="px-2.5 py-2">Item</th>
              <th className="px-2.5 py-2 text-right">Amount</th>
              <th className="px-2.5 py-2">GL Code</th>
              <th className="px-2.5 py-2">Department</th>
              <th className="px-2.5 py-2 text-center">GST</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((item, index) => {
              const selectedGl = item.categoryCode || defaultCategoryCode || ""
              const selectedDept = item.departmentCode || defaultDepartmentCode || ""
              return (
                <tr key={`${item.name}-${index}`} className="align-middle hover:bg-muted/30">
                  <td className="px-2.5 py-2">
                    <div className="font-medium leading-snug">{item.name || `Item ${index + 1}`}</div>
                    {item.description && (
                      <div className="text-xs text-muted-foreground">{item.description}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                    {formatCurrency((Number(item.total) || 0) * 100, item.currencyCode || currency)}
                  </td>
                  <td className="px-2.5 py-2 min-w-[160px]">
                    <Select
                      value={selectedGl || EMPTY_VALUE}
                      onValueChange={(value) =>
                        updateItem(index, { categoryCode: value === EMPTY_VALUE ? "" : value })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue placeholder="Select GL" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={EMPTY_VALUE}>Use receipt GL</SelectItem>
                        {glOptions.map((opt) => (
                          <SelectItem key={opt.code} value={opt.code}>
                            {opt.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-2.5 py-2 min-w-[140px]">
                    <Select
                      value={selectedDept || EMPTY_VALUE}
                      onValueChange={(value) =>
                        updateItem(index, { departmentCode: value === EMPTY_VALUE ? "" : value })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue placeholder="Select dept" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={EMPTY_VALUE}>Default dept</SelectItem>
                        {departments.map((dept) => (
                          <SelectItem key={dept.code} value={dept.code}>
                            {dept.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-2.5 py-2 text-center">
                    <div
                      className="inline-flex items-center justify-center"
                      title={
                        canEditGst
                          ? "Toggle whether 10% GST applies to this line item"
                          : "AI-detected GST (Accounts can override)"
                      }
                    >
                      <Checkbox
                        checked={Boolean(item.hasGst)}
                        disabled={!canEditGst}
                        onCheckedChange={(checked) => updateItem(index, { hasGst: checked === true })}
                        aria-label={`GST applies to ${item.name || `item ${index + 1}`}`}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/30 text-xs font-medium">
              <td className="px-2.5 py-2">Line items total ({items.length})</td>
              <td className="px-2.5 py-2 text-right tabular-nums">
                {formatCurrency(Math.round(totalDollars * 100), currency)}
              </td>
              <td colSpan={2} className="px-2.5 py-2 text-right text-muted-foreground">
                Calculated GST:
              </td>
              <td className="px-2.5 py-2 text-center tabular-nums">
                {formatCurrency(Math.round(gstDollars * 100), currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      )}
    </div>
  )
}
