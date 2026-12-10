"use client"

import { ChargeTo } from "@/components/transactions/gl-department-picker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { equalSplits } from "@/lib/gl-resolve"
import { useState } from "react"

const NO_CC_USER = "none"

export type OnBehalfChoices = {
  people: { id: string; name: string; email: string }[]
  departments: { code: string; name: string }[]
  /** Each person's default department code, if they have one. */
  homeByPerson: Record<string, string | null>
  /** The uploader when they are a cardholder, otherwise nobody. */
  defaultCcUserId: string | null
}

/**
 * Accounts only. Confirms whose expense this is (the CC user) and which departments carry the cost.
 * Choosing a person starts the split on their own department.
 */
export function OnBehalfFields({
  people,
  departments,
  homeByPerson,
  defaultCcUserId,
  hideDepartmentSplit = false,
  onHomeDepartmentChange,
}: OnBehalfChoices & {
  hideDepartmentSplit?: boolean
  onHomeDepartmentChange?: (code: string | undefined) => void
}) {
  const homeOf = (personId: string) => (personId ? (homeByPerson[personId] ?? undefined) : undefined)
  const startHome = homeOf(defaultCcUserId ?? "")

  const [ccUserId, setCcUserId] = useState(defaultCcUserId ?? "")
  const [checked, setChecked] = useState<string[]>(startHome ? [startHome] : [])
  const [percents, setPercents] = useState<Record<string, number>>(startHome ? { [startHome]: 100 } : {})
  const home = homeOf(ccUserId)

  function chooseCcUser(personId: string) {
    setCcUserId(personId)
    const next = homeOf(personId)
    setChecked(next ? [next] : [])
    setPercents(next ? { [next]: 100 } : {})
    onHomeDepartmentChange?.(next)
  }

  function setDepartments(next: string[]) {
    const ordered = departments.map((department) => department.code).filter((code) => next.includes(code))
    setChecked(ordered)
    setPercents(Object.fromEntries(equalSplits(ordered).map((split) => [split.code, split.percent])))
  }

  // Leaving the person's own department alone sends no split, so the receipt keeps following their department.
  const unchanged = checked.length === 0 || (checked.length === 1 && checked[0] === home)
  const splits = checked.map((code) => ({ code, percent: percents[code] ?? 0 }))

  return (
    <div className="space-y-4 rounded-md border bg-background/60 p-4">
      <div className="space-y-1.5">
        <label className="text-sm font-medium">On behalf of</label>
        <input type="hidden" name="ccUserId" value={ccUserId} />
        <Select
          value={ccUserId || NO_CC_USER}
          onValueChange={(value) => chooseCcUser(value === NO_CC_USER ? "" : value)}
        >
          <SelectTrigger className="h-10 bg-background">
            <SelectValue placeholder="Not assigned" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_CC_USER}>Not assigned</SelectItem>
            {people.map((person) => (
              <SelectItem key={person.id} value={person.id}>
                {person.name || person.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">The person this expense belongs to. Check it before you save.</p>
      </div>

      {!hideDepartmentSplit && (
        <ChargeTo
          departments={departments}
          homeCode={home}
          homeLabel="their department"
          allowEmpty
          emptyHint="Not split. The CC user's own department is used when exported."
          checked={checked}
          percents={percents}
          onDepartments={setDepartments}
          onPercents={setPercents}
        />
      )}
      <input type="hidden" name="departmentSplits" value={unchanged ? "" : JSON.stringify(splits)} />
    </div>
  )
}
