"use client"

import {
  combineFieldsAction,
  createNrCodeAction,
  createNrCodeRowAction,
  deleteNrCodeAction,
  linkNrCodeAction,
  reloadGlCodesFromSheetAction,
  renameFieldAction,
  seedFromSheetAction,
  setFieldDepartmentsAction,
  setNrIgnoredAction,
  splitFieldAction,
  updateNrCodeRowAction,
} from "@/app/(app)/settings/categories/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState, useTransition } from "react"

export type BoardField = {
  id: string
  key: string
  name: string
  combined: boolean
  postCode: string | null
  members: string[]
  departmentIds: string[]
}

export type BoardData = {
  departments: { id: string; code: string; name: string }[]
  fields: BoardField[]
  nr: {
    id: string
    code: string
    name: string
    efiCode: string | null
    ignored: boolean
  }[]
  efiCodes: { code: string; name: string }[]
}

type NrRow = BoardData["nr"][number]
type NrInput = { code: string; name: string; efiCode: string | null }

type DragData = { fieldId: string; origin: string | null; ids: string[] }
type Dialog =
  | { kind: "combine"; ids: string[] }
  | { kind: "rename"; field: BoardField }
  | { kind: "new-gl" }
  | { kind: "new-nr" }
  | { kind: "edit-nr"; nr: NrRow }
  | { kind: "delete-nr"; nr: NrRow }
  | null

// Radix Select cannot use an empty string as a value, so these stand in for "no choice".
const NONE = "__none__"

const boardCollision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  if (hits.length > 0) return hits
  return closestCenter(args)
}

const TONE = ["border-teal-600", "border-amber-500", "border-violet-600", "border-blue-700", "border-emerald-700", "border-rose-700", "border-yellow-700"]
const POOL_ID = "pool"

function fieldDragId(fieldId: string, origin: string | null) {
  return origin ? `lane:${origin}:${fieldId}` : `pool:${fieldId}`
}

function parseDropTarget(overId: string): { kind: "pool" } | { kind: "department"; departmentId: string } | { kind: "combine"; fieldId: string } | null {
  if (overId === POOL_ID) return { kind: "pool" }
  if (overId.startsWith("dept:")) return { kind: "department", departmentId: overId.slice(5) }
  if (overId.startsWith("combine:")) return { kind: "combine", fieldId: overId.slice(8) }
  // Dropping onto a card inside a lane still counts as that department.
  if (overId.startsWith("lane:")) {
    const parts = overId.split(":")
    if (parts.length >= 3) return { kind: "department", departmentId: parts[1] }
  }
  return null
}

export function GlCodesBoard({ data, hasDepartments }: { data: BoardData; hasDepartments: boolean }) {
  const router = useRouter()
  const [tab, setTab] = useState<"board" | "nr">("board")
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<"all" | "unassigned" | "combined">("all")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Local board state updates instantly; department saves go to the server in the background.
  const [fields, setFields] = useState(data.fields)
  const pendingSaves = useRef(0)
  const [savingCount, setSavingCount] = useState(0)
  const [activeDrag, setActiveDrag] = useState<DragData | null>(null)
  const [overDepartmentId, setOverDepartmentId] = useState<string | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  useEffect(() => {
    if (pendingSaves.current === 0) setFields(data.fields)
  }, [data.fields])

  const fieldById = useMemo(() => new Map(fields.map((field) => [field.id, field])), [fields])
  const nameOf = useMemo(() => new Map(data.efiCodes.map((row) => [row.code, row.name])), [data.efiCodes])

  function run(work: () => Promise<{ success: boolean; error?: string }>, done?: string) {
    setMessage(null)
    startTransition(async () => {
      const result = await work()
      if (!result.success) setMessage({ kind: "error", text: result.error ?? "Something went wrong" })
      else if (done) setMessage({ kind: "info", text: done })
      router.refresh()
    })
  }

  /** Instant UI update, then save in the background. On failure, roll the local board back. */
  function patchDepartments(fieldIds: string[], addIds: string[], removeIds: string[]) {
    if (fieldIds.length === 0) return
    setMessage(null)
    let snapshot: BoardField[] | null = null
    setFields((current) => {
      snapshot = current
      return current.map((field) => {
        if (!fieldIds.includes(field.id)) return field
        const without = field.departmentIds.filter((id) => !removeIds.includes(id))
        const next = without.concat(addIds.filter((id) => !without.includes(id)))
        if (next.length === field.departmentIds.length && next.every((id, index) => id === field.departmentIds[index])) {
          return field
        }
        return { ...field, departmentIds: next }
      })
    })
    pendingSaves.current += 1
    setSavingCount((count) => count + 1)
    void setFieldDepartmentsAction(fieldIds, addIds, removeIds)
      .then((result) => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1)
        setSavingCount((count) => Math.max(0, count - 1))
        if (!result.success) {
          if (snapshot) setFields(snapshot)
          setMessage({ kind: "error", text: result.error ?? "Could not save that change." })
          return
        }
        if (pendingSaves.current === 0) router.refresh()
      })
      .catch(() => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1)
        setSavingCount((count) => Math.max(0, count - 1))
        if (snapshot) setFields(snapshot)
        setMessage({ kind: "error", text: "Could not save that change." })
      })
  }

  function patchRename(fieldId: string, name: string, postCode: string | null) {
    setMessage(null)
    let snapshot: BoardField[] | null = null
    setFields((current) => {
      snapshot = current
      return current.map((field) => {
        if (field.id !== fieldId) return field
        return {
          ...field,
          name,
          postCode: field.combined ? postCode : field.postCode,
        }
      })
    })
    pendingSaves.current += 1
    setSavingCount((count) => count + 1)
    void renameFieldAction(fieldId, name, postCode)
      .then((result) => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1)
        setSavingCount((count) => Math.max(0, count - 1))
        if (!result.success) {
          if (snapshot) setFields(snapshot)
          setMessage({ kind: "error", text: result.error ?? "Could not rename that GL code." })
          return
        }
        if (pendingSaves.current === 0) router.refresh()
      })
      .catch(() => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1)
        setSavingCount((count) => Math.max(0, count - 1))
        if (snapshot) setFields(snapshot)
        setMessage({ kind: "error", text: "Could not rename that GL code." })
      })
  }

  if (!hasDepartments) {
    return (
      <div className="space-y-4 rounded-md border p-6">
        <h3 className="text-lg font-semibold">Set up departments</h3>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Load the departments, Essential Flavours GL codes, Network Research (NR) codes, and cardholder departments from
          the credit card workbook. This only runs once, and only when no departments exist yet.
        </p>
        <Button
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await seedFromSheetAction()
              if (!result.success) return result
              const s = result.summary
              setMessage({
                kind: "info",
                text: `Loaded ${s.departments} departments, ${s.glFields} GL codes, ${s.nrCodes} NR codes. ${s.peopleMatched} people assigned.${
                  s.unmatched.length ? ` Not found as users: ${s.unmatched.join(", ")}.` : ""
                }`,
              })
              return { success: true }
            })
          }
        >
          Load from sheet
        </Button>
        {message && <p className={`text-sm ${message.kind === "error" ? "text-red-600" : "text-green-700"}`}>{message.text}</p>}
      </div>
    )
  }

  const visible = fields
    .filter((field) => {
      if (filter === "unassigned" && field.departmentIds.length > 0) return false
      if (filter === "combined" && !field.combined) return false
      const q = query.trim().toLowerCase()
      if (!q) return true
      return field.name.toLowerCase().includes(q) || field.members.some((member) => member.includes(q))
    })
    .sort((a, b) => (a.combined === b.combined ? a.name.localeCompare(b.name) : a.combined ? -1 : 1))

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function openCombine(ids: string[]) {
    if (ids.length < 2) return
    setDialog({ kind: "combine", ids })
  }

  function onDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragData | undefined
    if (!data) return
    setActiveDrag(data)
  }

  function onDragOver(event: DragOverEvent) {
    const overId = event.over?.id ? String(event.over.id) : null
    if (!overId) {
      setOverDepartmentId(null)
      return
    }
    const target = parseDropTarget(overId)
    setOverDepartmentId(target?.kind === "department" ? target.departmentId : null)
  }

  function onDragEnd(event: DragEndEvent) {
    const data = (event.active.data.current as DragData | undefined) ?? activeDrag
    const overId = event.over?.id ? String(event.over.id) : null
    setActiveDrag(null)
    setOverDepartmentId(null)
    if (!data || !overId) return

    const target = parseDropTarget(overId)
    if (!target) return

    if (target.kind === "combine") {
      if (data.origin === null && !data.ids.includes(target.fieldId)) openCombine([...data.ids, target.fieldId])
      return
    }

    if (target.kind === "pool") {
      if (data.origin) patchDepartments(data.ids, [], [data.origin])
      return
    }

    if (target.departmentId === data.origin) return
    patchDepartments(data.ids, [target.departmentId], data.origin ? [data.origin] : [])
  }

  function onDragCancel() {
    setActiveDrag(null)
    setOverDepartmentId(null)
  }

  function cardTags(field: BoardField) {
    const count = field.departmentIds.length
    if (count === 0) return <Tag tone="warn">Unassigned</Tag>
    const deptNames = data.departments
      .filter((department) => field.departmentIds.includes(department.id))
      .map((department) => `${department.code} ${department.name}`.trim())
    return (
      <TooltipProvider delayDuration={100}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-default">
              <Tag tone="muted">{count} dept{count > 1 ? "s" : ""}</Tag>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs">
            <ul className="space-y-0.5">
              {deptNames.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
  }

  function reloadFromSheet() {
    if (!window.confirm("Replace the GL board and NR codes from the workbook? Departments and people stay as they are.")) {
      return
    }
    run(async () => {
      const result = await reloadGlCodesFromSheetAction()
      if (!result.success) return result
      const s = result.summary
      setMessage({
        kind: "info",
        text: `Reloaded ${s.glFields} GL codes and ${s.nrCodes} NR codes. Departments and people were kept.`,
      })
      return { success: true }
    })
  }

  const overlayField = activeDrag ? fieldById.get(activeDrag.fieldId) : null
  // Ignored codes are deliberately left unlinked, so they do not count as work to do.
  const unlinkedCount = data.nr.filter((row) => !row.efiCode && !row.ignored).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2 border-b">
        <TabButton active={tab === "board"} onClick={() => setTab("board")}>
          Department visibility
        </TabButton>
        <TabButton active={tab === "nr"} onClick={() => setTab("nr")}>
          NR codes
          {unlinkedCount > 0 && (
            <span className="ml-2 rounded-full bg-amber-100 px-2 text-xs text-amber-800">{unlinkedCount} unlinked</span>
          )}
        </TabButton>
        <span className="flex-1" />
        <Button variant="outline" size="sm" className="mb-1" disabled={pending} onClick={reloadFromSheet}>
          Reload GL codes from sheet
        </Button>
      </div>

      {message && (
        <p className={`text-sm ${message.kind === "error" ? "text-red-600" : "text-green-700"}`}>{message.text}</p>
      )}
      {savingCount > 0 && !message && <p className="text-xs text-muted-foreground">Saving…</p>}

      {tab === "board" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="Search GL codes..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="w-60"
            />
            {(["all", "unassigned", "combined"] as const).map((value) => (
              <button
                key={value}
                onClick={() => setFilter(value)}
                className={`rounded-full border px-3 py-1 text-xs ${filter === value ? "bg-primary text-primary-foreground" : ""}`}
              >
                {value === "all" ? "All" : value === "unassigned" ? "Unassigned" : "Combined"}
              </button>
            ))}
            <span className="flex-1" />
            <span className="text-xs text-muted-foreground">
              Drag a GL code onto a department. Tick two to combine.
            </span>
            <Button variant="outline" disabled={selected.size < 2} onClick={() => openCombine([...selected])}>
              {selected.size >= 2 ? `Combine ${selected.size} selected` : "Combine selected"}
            </Button>
            <Button onClick={() => setDialog({ kind: "new-gl" })}>+ New GL code</Button>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={boardCollision}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
            onDragCancel={onDragCancel}
          >
            <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
              <PoolColumn
                fields={visible}
                total={fields.length}
                selected={selected}
                activeFieldId={activeDrag?.fieldId ?? null}
                isOverPool={Boolean(activeDrag?.origin)}
                onToggle={toggleSelected}
                onRename={(field) => setDialog({ kind: "rename", field })}
                onSplit={(id) => run(() => splitFieldAction(id), "Split back into GL codes")}
                cardTags={cardTags}
              />

              <div className="flex gap-3 overflow-x-auto pb-2">
                {data.departments.map((department, index) => {
                  const members = fields.filter((field) => field.departmentIds.includes(department.id))
                  const showGap =
                    overDepartmentId === department.id &&
                    activeDrag !== null &&
                    activeDrag.origin !== department.id
                  return (
                    <DepartmentLane
                      key={department.id}
                      department={department}
                      tone={TONE[index % TONE.length]}
                      members={members}
                      showGap={showGap}
                      activeFieldId={activeDrag?.fieldId ?? null}
                      onRemove={(fieldId) => patchDepartments([fieldId], [], [department.id])}
                    />
                  )
                })}
                {data.departments.length === 0 && <p className="text-sm text-muted-foreground">No departments yet.</p>}
              </div>
            </div>

            <DragOverlay dropAnimation={null}>
              {overlayField ? (
                <div className="w-56 cursor-grabbing rounded-md border bg-background p-2 text-sm shadow-lg ring-2 ring-primary/30">
                  <div className="font-medium leading-snug">
                    {!overlayField.combined && <span className="mr-1 font-mono text-xs">{overlayField.key}</span>}
                    {overlayField.name}
                  </div>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </>
      )}

      {tab === "nr" && (
        <NrTable
          data={data}
          onAdd={() => setDialog({ kind: "new-nr" })}
          onEdit={(nr) => setDialog({ kind: "edit-nr", nr })}
          onDelete={(nr) => setDialog({ kind: "delete-nr", nr })}
          onIgnore={(nr, ignored) =>
            run(() => setNrIgnoredAction(nr.id, ignored), ignored ? `Ignored ${nr.code}` : `Restored ${nr.code}`)
          }
          onLink={(id, efiCode) => run(() => linkNrCodeAction(id, efiCode))}
        />
      )}

      {dialog?.kind === "combine" && (
        <CombineDialog
          fields={dialog.ids.map((id) => fieldById.get(id)).filter((field): field is BoardField => !!field)}
          nameOf={nameOf}
          onClose={() => setDialog(null)}
          onSave={(name, postCode) => {
            setDialog(null)
            setSelected(new Set())
            run(() => combineFieldsAction(dialog.ids, name, postCode), `Combined into "${name}"`)
          }}
        />
      )}
      {dialog?.kind === "rename" && (
        <RenameDialog
          field={dialog.field}
          onClose={() => setDialog(null)}
          onSave={(name, postCode) => {
            const id = dialog.field.id
            setDialog(null)
            patchRename(id, name, postCode)
          }}
        />
      )}
      {dialog?.kind === "new-gl" && (
        <NewGlDialog
          onClose={() => setDialog(null)}
          onSave={(code, name) => {
            setDialog(null)
            run(() => createNrCodeAction(code, name), `Created ${code}. Drag it onto departments to show it.`)
          }}
        />
      )}
      {dialog?.kind === "new-nr" && (
        <NrDialog
          title="New NR code"
          submitLabel="Create NR code"
          efiCodes={data.efiCodes}
          onClose={() => setDialog(null)}
          onSave={(input) => {
            setDialog(null)
            run(() => createNrCodeRowAction(input), `Created ${input.code}`)
          }}
        />
      )}
      {dialog?.kind === "edit-nr" && (
        <NrDialog
          title="Edit NR code"
          submitLabel="Save"
          initial={dialog.nr}
          efiCodes={data.efiCodes}
          onClose={() => setDialog(null)}
          onSave={(input) => {
            const id = dialog.nr.id
            setDialog(null)
            run(() => updateNrCodeRowAction(id, input), `Saved ${input.code}`)
          }}
        />
      )}
      {dialog?.kind === "delete-nr" && (
        <DeleteNrDialog
          nr={dialog.nr}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            const { id, code } = dialog.nr
            setDialog(null)
            run(() => deleteNrCodeAction(id), `Deleted ${code}`)
          }}
        />
      )}
    </div>
  )
}

function PoolColumn({
  fields,
  total,
  selected,
  activeFieldId,
  isOverPool,
  onToggle,
  onRename,
  onSplit,
  cardTags,
}: {
  fields: BoardField[]
  total: number
  selected: Set<string>
  activeFieldId: string | null
  isOverPool: boolean
  onToggle: (id: string) => void
  onRename: (field: BoardField) => void
  onSplit: (id: string) => void
  cardTags: (field: BoardField) => React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: POOL_ID })
  return (
    <div
      ref={setNodeRef}
      className={`flex max-h-[70vh] min-h-[320px] flex-col rounded-md border bg-muted/30 ${isOver && isOverPool ? "ring-2 ring-primary/40" : ""}`}
    >
      <div className="flex items-center justify-between border-b px-3 py-2 text-sm font-medium">
        <span>GL codes (EFI)</span>
        <span className="text-xs text-muted-foreground">
          {fields.length} of {total}
        </span>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {isOver && isOverPool && <DropGap label="Remove from department" />}
        {fields.map((field) => (
          <PoolCard
            key={field.id}
            field={field}
            selected={selected}
            dragging={activeFieldId === field.id}
            onToggle={onToggle}
            onRename={onRename}
            onSplit={onSplit}
            cardTags={cardTags}
          />
        ))}
        {fields.length === 0 && <p className="p-4 text-center text-xs text-muted-foreground">No GL codes match</p>}
      </div>
    </div>
  )
}

function PoolCard({
  field,
  selected,
  dragging,
  onToggle,
  onRename,
  onSplit,
  cardTags,
}: {
  field: BoardField
  selected: Set<string>
  dragging: boolean
  onToggle: (id: string) => void
  onRename: (field: BoardField) => void
  onSplit: (id: string) => void
  cardTags: (field: BoardField) => React.ReactNode
}) {
  const ids = selected.has(field.id) ? [...selected] : [field.id]
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: fieldDragId(field.id, null),
    data: { fieldId: field.id, origin: null, ids } satisfies DragData,
  })
  // Separate id from the draggable so dnd-kit can tell drop-to-combine apart from the drag source.
  const droppable = useDroppable({ id: `combine:${field.id}` })

  return (
    <div
      ref={(node) => {
        setNodeRef(node)
        droppable.setNodeRef(node)
      }}
      {...listeners}
      {...attributes}
      className={`cursor-grab rounded-md border bg-background p-2 text-sm active:cursor-grabbing ${
        isDragging || dragging ? "opacity-40" : ""
      } ${droppable.isOver ? "ring-2 ring-primary/50" : ""}`}
    >
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={selected.has(field.id)}
          onChange={() => onToggle(field.id)}
          onPointerDown={(event) => event.stopPropagation()}
        />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-snug">
            {!field.combined && <span className="mr-1 font-mono text-xs">{field.key}</span>}
            {field.name}
            {field.combined && <Tag tone="muted">combined</Tag>}
          </div>
          {field.combined && (
            <div className="mt-1 flex flex-wrap gap-1">
              {field.members.map((nr) => (
                <span key={nr} className="rounded bg-muted px-1 font-mono text-xs">
                  {nr}
                </span>
              ))}
            </div>
          )}
          <div className="mt-1 flex flex-wrap gap-1">{cardTags(field)}</div>
        </div>
        <div className="flex flex-col gap-1">
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => onRename(field)}
            onPointerDown={(event) => event.stopPropagation()}
            title={field.combined ? "Rename or change post code" : "Rename"}
          >
            ✎
          </button>
          {field.combined && (
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground"
              title="Split back into the individual GL codes"
              onClick={() => onSplit(field.id)}
              onPointerDown={(event) => event.stopPropagation()}
            >
              split
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function DepartmentLane({
  department,
  tone,
  members,
  showGap,
  activeFieldId,
  onRemove,
}: {
  department: BoardData["departments"][number]
  tone: string
  members: BoardField[]
  showGap: boolean
  activeFieldId: string | null
  onRemove: (fieldId: string) => void
}) {
  const { setNodeRef } = useDroppable({ id: `dept:${department.id}` })
  const gapOpen = showGap

  return (
    <div
      ref={setNodeRef}
      className={`flex max-h-[70vh] min-h-[320px] w-56 shrink-0 flex-col rounded-md border border-t-4 bg-background transition-shadow ${tone} ${
        gapOpen ? "ring-2 ring-primary/40" : ""
      }`}
    >
      <div className="border-b px-3 py-2">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span>
            {department.code} {department.name}
          </span>
          <span className="text-xs text-muted-foreground">{members.length}</span>
        </div>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {gapOpen && <DropGap label="Drop here" />}
        {members.map((field) => (
          <LaneCard
            key={field.id}
            field={field}
            departmentId={department.id}
            dragging={activeFieldId === field.id}
            onRemove={onRemove}
          />
        ))}
        {members.length === 0 && !gapOpen && (
          <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
            Drop GL codes here. Cardholders in this department only see these.
          </p>
        )}
      </div>
    </div>
  )
}

function LaneCard({
  field,
  departmentId,
  dragging,
  onRemove,
}: {
  field: BoardField
  departmentId: string
  dragging: boolean
  onRemove: (fieldId: string) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: fieldDragId(field.id, departmentId),
    data: { fieldId: field.id, origin: departmentId, ids: [field.id] } satisfies DragData,
  })

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`cursor-grab rounded-md border bg-muted/30 p-2 text-sm active:cursor-grabbing ${
        isDragging || dragging ? "opacity-40" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <span className="font-medium leading-snug">{field.name}</span>
        <button
          type="button"
          className="shrink-0 text-muted-foreground hover:text-red-600"
          title="Remove from this department"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onRemove(field.id)
          }}
        >
          ×
        </button>
      </div>
    </div>
  )
}

function DropGap({ label }: { label: string }) {
  return (
    <div className="flex h-14 items-center justify-center rounded-md border-2 border-dashed border-primary/50 bg-primary/5 text-xs font-medium text-primary">
      {label}
    </div>
  )
}

function Tag({ tone, children }: { tone: "ok" | "warn" | "bad" | "muted"; children: React.ReactNode }) {
  const styles = {
    ok: "bg-emerald-100 text-emerald-800",
    warn: "bg-amber-100 text-amber-800",
    bad: "bg-red-100 text-red-800",
    muted: "bg-muted text-muted-foreground",
  }
  return <span className={`rounded-full px-2 py-0.5 text-xs whitespace-nowrap ${styles[tone]}`}>{children}</span>
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${active ? "border-foreground" : "border-transparent text-muted-foreground"}`}
    >
      {children}
    </button>
  )
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onMouseDown={onClose}>
      <div className="w-[460px] max-w-[92vw] rounded-xl bg-background p-5 shadow-xl" onMouseDown={(event) => event.stopPropagation()}>
        <h3 className="mb-3 text-lg font-semibold">{title}</h3>
        {children}
      </div>
    </div>
  )
}

function CombineDialog({
  fields,
  nameOf,
  onClose,
  onSave,
}: {
  fields: BoardField[]
  nameOf: Map<string, string>
  onClose: () => void
  onSave: (name: string, postCode: string | null) => void
}) {
  const codes = [...new Set(fields.flatMap((field) => field.members))]
  const [name, setName] = useState(fields.length === 1 ? fields[0].name : "")
  const [post, setPost] = useState("")
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal title="Combine GL codes" onClose={onClose}>
      <p className="mb-3 text-sm text-muted-foreground">
        Cardholders see one field. SAP posts the Essential Flavours code you choose here.
      </p>
      <div className="mb-3 flex flex-wrap gap-1">
        {codes.map((code) => (
          <span key={code} className="rounded bg-muted px-1 font-mono text-xs">
            {code} {nameOf.get(code)}
          </span>
        ))}
      </div>
      <label className="text-sm font-medium">Name shown to cardholders</label>
      <Input className="mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Meals & Entertainment" />
      <label className="mt-3 block text-sm font-medium">When exported to SAP</label>
      <Select value={post || NONE} onValueChange={(value) => setPost(value === NONE ? "" : value)}>
        <SelectTrigger className="mt-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Accounts choose the exact code at review</SelectItem>
          {codes.map((code) => (
            <SelectItem key={code} value={code}>
              Always post to {code} {nameOf.get(code)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            if (!name.trim()) return setError("Enter a name")
            onSave(name.trim(), post || null)
          }}
        >
          Combine
        </Button>
      </div>
    </Modal>
  )
}

function RenameDialog({
  field,
  onClose,
  onSave,
}: {
  field: BoardField
  onClose: () => void
  onSave: (name: string, postCode: string | null) => void
}) {
  const [name, setName] = useState(field.name)
  const [post, setPost] = useState(field.postCode ?? "")
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal title={field.combined ? "Edit combined field" : "Rename GL code"} onClose={onClose}>
      <label className="text-sm font-medium">Name shown to cardholders</label>
      <Input className="mt-1" value={name} onChange={(event) => setName(event.target.value)} />
      {field.combined && (
        <>
          <label className="mt-3 block text-sm font-medium">When exported to SAP</label>
          <Select value={post || NONE} onValueChange={(value) => setPost(value === NONE ? "" : value)}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Accounts choose the exact code at review</SelectItem>
              {field.members.map((code) => (
                <SelectItem key={code} value={code}>
                  Always post to {code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => {
            if (!name.trim()) return setError("Enter a name")
            onSave(name.trim(), field.combined ? post || null : null)
          }}
        >
          Save
        </Button>
      </div>
    </Modal>
  )
}

function NewGlDialog({ onClose, onSave }: { onClose: () => void; onSave: (code: string, name: string) => void }) {
  const [code, setCode] = useState("")
  const [name, setName] = useState("")
  return (
    <Modal title="New GL code" onClose={onClose}>
      <p className="mb-3 text-sm text-muted-foreground">
        The Essential Flavours code cardholders pick. It stays hidden until you drag it onto a department.
      </p>
      <label className="text-sm font-medium">Code</label>
      <Input className="mt-1 font-mono" value={code} onChange={(event) => setCode(event.target.value)} placeholder="e.g. 2230" />
      <label className="mt-3 block text-sm font-medium">Name</label>
      <Input className="mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Trade Shows" />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onSave(code, name)}>Create</Button>
      </div>
    </Modal>
  )
}

function NrDialog({
  title,
  submitLabel,
  initial,
  efiCodes,
  onClose,
  onSave,
}: {
  title: string
  submitLabel: string
  initial?: NrInput
  efiCodes: BoardData["efiCodes"]
  onClose: () => void
  onSave: (input: NrInput) => void
}) {
  const [code, setCode] = useState(initial?.code ?? "")
  const [name, setName] = useState(initial?.name ?? "")
  const [efiCode, setEfiCode] = useState(initial?.efiCode ?? NONE)
  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-3 text-sm text-muted-foreground">
        The Network Research code. Link it to the Essential Flavours GL code cardholders pick.
      </p>
      <label className="text-sm font-medium">Link to GL code (EFI)</label>
      <Select value={efiCode ?? NONE} onValueChange={setEfiCode}>
        <SelectTrigger className="mt-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Not linked</SelectItem>
          {efiCodes.map((row) => (
            <SelectItem key={row.code} value={row.code}>
              {row.code} {row.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <label className="mt-3 block text-sm font-medium">NR code</label>
      <Input className="mt-1 font-mono" value={code} onChange={(event) => setCode(event.target.value)} placeholder="e.g. 2060" />
      <label className="mt-3 block text-sm font-medium">Account name</label>
      <Input className="mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Stationery" />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onSave({ code, name, efiCode: efiCode === NONE ? null : efiCode })}>{submitLabel}</Button>
      </div>
    </Modal>
  )
}

function DeleteNrDialog({ nr, onClose, onConfirm }: { nr: NrRow; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal title="Delete NR code" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Delete <span className="font-mono">{nr.code}</span> {nr.name}? This cannot be undone. To leave it out of the
        warning without deleting it, use Ignore instead.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="destructive" onClick={onConfirm}>
          Delete
        </Button>
      </div>
    </Modal>
  )
}

function nrStatus(row: NrRow) {
  if (row.ignored) return "Ignored"
  if (row.efiCode) return "Linked"
  return "Unlinked"
}

function NrTable({
  data,
  onAdd,
  onEdit,
  onDelete,
  onIgnore,
  onLink,
}: {
  data: BoardData
  onAdd: () => void
  onEdit: (nr: NrRow) => void
  onDelete: (nr: NrRow) => void
  onIgnore: (nr: NrRow, ignored: boolean) => void
  onLink: (nrId: string, efiCode: string | null) => void
}) {
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<"all" | "unlinked" | "ignored">("all")
  const nameOf = useMemo(() => new Map(data.efiCodes.map((row) => [row.code, row.name])), [data.efiCodes])
  const unlinked = data.nr.filter((row) => !row.efiCode && !row.ignored).length
  const rows = data.nr.filter((row) => {
    if (status === "unlinked" && (row.efiCode || row.ignored)) return false
    if (status === "ignored" && !row.ignored) return false
    const q = query.trim().toLowerCase()
    const linkedName = row.efiCode ? (nameOf.get(row.efiCode) ?? "") : ""
    return !q || row.code.toLowerCase().includes(q) || row.name.toLowerCase().includes(q) || linkedName.toLowerCase().includes(q)
  })
  return (
    <div className="space-y-4">
      {unlinked > 0 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {unlinked} NR codes are not linked to an Essential Flavours GL code. Ignore any that do not need a link.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Search NR code or name..." value={query} onChange={(event) => setQuery(event.target.value)} className="w-64" />
        {(["all", "unlinked", "ignored"] as const).map((value) => (
          <button
            key={value}
            onClick={() => setStatus(value)}
            className={`rounded-full border px-3 py-1 text-xs ${status === value ? "bg-primary text-primary-foreground" : ""}`}
          >
            {value === "all" ? "All" : value === "unlinked" ? "Unlinked" : "Ignored"}
          </button>
        ))}
        <span className="flex-1" />
        <Button onClick={onAdd}>+ New NR code</Button>
      </div>
      <div className="overflow-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">NR code</th>
              <th className="px-3 py-2 font-medium">Account name</th>
              <th className="px-3 py-2 font-medium">Linked GL Code (EFI)</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t">
                <td className="px-3 py-2 font-mono text-xs">{row.code}</td>
                <td className="px-3 py-2">{row.name}</td>
                <td className="px-3 py-2">
                  <Select value={row.efiCode ?? NONE} onValueChange={(value) => onLink(row.id, value === NONE ? null : value)}>
                    <SelectTrigger className="w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Not linked</SelectItem>
                      {data.efiCodes.map((efi) => (
                        <SelectItem key={efi.code} value={efi.code}>
                          {efi.code} {efi.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className="px-3 py-2">{nrStatus(row)}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                    {!row.efiCode && (
                      <Button variant="outline" size="sm" onClick={() => onIgnore(row, !row.ignored)}>
                        {row.ignored ? "Restore" : "Ignore"}
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => onEdit(row)}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700" onClick={() => onDelete(row)}>
                      Delete
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                  No NR codes match
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
