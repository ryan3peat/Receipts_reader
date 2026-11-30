"use client"

import { useNotification } from "@/app/(app)/context"
import { deleteTransactionAction } from "@/app/(app)/transactions/actions"
import { deleteUnsortedFileAction, saveFileAsTransactionAction } from "@/app/(app)/unsorted/actions"
import { CurrencyConverterTool } from "@/components/agents/currency-converter"
import { ItemsDetectTool } from "@/components/agents/items-detect"
import ToolWindow from "@/components/agents/tool-window"
import { FormError } from "@/components/forms/error"
import { FormSelectCategory } from "@/components/forms/select-category"
import { FormSelectCurrency } from "@/components/forms/select-currency"
import { FormSelectProject } from "@/components/forms/select-project"
import { DocumentKindTag } from "@/components/transactions/document-kind-tag"
import { GlDepartmentPicker } from "@/components/transactions/gl-department-picker"
import { OnBehalfFields, type OnBehalfChoices } from "@/components/unsorted/on-behalf-fields"
import type { GlPicker } from "@/lib/gl-options"
import { FormSelectType } from "@/components/forms/select-type"
import { NetAmountAfterGst } from "@/components/forms/net-amount-after-gst"
import { FormInput, FormTextarea } from "@/components/forms/simple"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ActionState } from "@/lib/actions"
import { requestFileAnalysis } from "@/lib/analyze-client"
import { analyzeLimiter, analyzeProgress } from "@/lib/analyze-queue"
import { isFieldShownInForm } from "@/lib/field-validation"
import { Category, Currency, Field, File, Project, Transaction } from "@/prisma/client"
import { receiptsInOutput } from "@/lib/multi-receipt"
import { format } from "date-fns"
import { ArrowDownToLine, Brain, Loader2, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { startTransition, useEffect, useActionState, useMemo, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
import { DuplicateModal } from "../transactions/duplicate-modal"

function SaveButton({ isSaving }: { isSaving: boolean }) {
  const { pending } = useFormStatus()
  const loading = pending || isSaving

  return (
    <Button type="submit" disabled={loading} data-save-button>
      {loading ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          Saving...
        </>
      ) : (
        <>
          <ArrowDownToLine className="h-4 w-4" />
          Save as Transaction
        </>
      )}
    </Button>
  )
}

export default function AnalyzeForm({
  file,
  categories,
  picker,
  projects,
  currencies,
  fields,
  settings,
  analyzeConcurrency,
  autoAnalyze = false,
  accounts = null,
}: {
  file: File
  categories: Pick<Category, "code" | "name" | "color">[]
  picker: GlPicker | null
  projects: Project[]
  currencies: Currency[]
  fields: Field[]
  settings: Record<string, string>
  analyzeConcurrency: number
  autoAnalyze?: boolean
  /** Accounts only: who the expense is for, and the departments that carry the cost. */
  accounts?: OnBehalfChoices | null
}) {
  const { showNotification } = useNotification()
  const router = useRouter()
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  // Cardholders upload one receipt at a time. If the image seems to hold several, they are asked to split it up.
  const [multipleReceipts, setMultipleReceipts] = useState(() =>
    accounts ? 0 : receiptsInOutput(file.cachedParseResult).length
  )
  const [hasAnalyzed, setHasAnalyzed] = useState(
    Object.keys(file.cachedParseResult || {}).length > 0
  )
  const [analyzeStep, setAnalyzeStep] = useState<string>("")
  const [analyzeError, setAnalyzeError] = useState<string>("")
  const [deleteState, deleteAction, isDeleting] = useActionState(deleteUnsortedFileAction, null)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false)
  const [duplicateData, setDuplicateData] = useState<ActionState<Transaction>["duplicateData"] | null>(null)
  const [pendingFormData, setPendingFormData] = useState<FormData | null>(null)

  useEffect(() => {
    analyzeLimiter.setMax(analyzeConcurrency)
  }, [analyzeConcurrency])

  useEffect(() => {
    return () => analyzeProgress.clear(file.id)
  }, [file.id])

  const fieldMap = useMemo(() => {
    return fields.reduce(
      (acc, field) => {
        acc[field.code] = field
        return acc
      },
      {} as Record<string, Field>
    )
  }, [fields])

  const allExtraFields = useMemo(() => fields.filter((field) => field.isExtra), [fields])
  const extraFields = useMemo(() => allExtraFields.filter((field) => field.code !== "documentKind"), [allExtraFields])
  const initialFormState = useMemo(() => {
    const baseState = {
      name: file.filename,
      merchant: "",
      description: "",
      type: settings.default_type,
      total: 0.0,
      currencyCode: settings.default_currency,
      convertedTotal: 0.0,
      convertedCurrencyCode: settings.default_currency,
      categoryCode: categories.some((category) => category.code === settings.default_category)
        ? settings.default_category
        : "",
      projectCode: projects.some((project) => project.code === settings.default_project)
        ? settings.default_project
        : "",
      issuedAt: "",
      note: "",
      text: "",
      items: [],
    }

    // Add extra fields
    const extraFieldsState = allExtraFields.reduce(
      (acc, field) => {
        acc[field.code] = ""
        return acc
      },
      {} as Record<string, string>
    )

    // Load cached results if they exist
    const cachedResults = file.cachedParseResult
      ? Object.fromEntries(
          Object.entries(file.cachedParseResult as Record<string, string>).filter(
            ([, value]) => value !== null && value !== undefined && value !== ""
          )
        )
      : {}

    const merged = {
      ...baseState,
      ...extraFieldsState,
      ...cachedResults,
    }
    if (!categories.some((category) => category.code === merged.categoryCode)) merged.categoryCode = ""
    if (!projects.some((project) => project.code === merged.projectCode)) merged.projectCode = ""
    return merged
  }, [file.filename, settings, allExtraFields, file.cachedParseResult, categories, projects])
  const [formData, setFormData] = useState(initialFormState)

  async function saveAsTransaction(formData: FormData) {
    setSaveError("")
    setIsSaving(true)
    startTransition(async () => {
      const result = await saveFileAsTransactionAction(null, formData)
      setIsSaving(false)

      if (result.success) {
        showNotification({ code: "global.banner", message: "Saved!", type: "success" })
        showNotification({ code: "sidebar.transactions", message: "new" })
        setTimeout(() => showNotification({ code: "sidebar.transactions", message: "" }), 3000)
      } else if (result.error === "DUPLICATE_FOUND" && result.duplicateData) {
        setDuplicateData(result.duplicateData)
        setPendingFormData(formData) // Save the form data so we can retry later
        setIsDuplicateModalOpen(true)
      } else {
        setSaveError(result.error ? result.error : "Something went wrong...")
        showNotification({ code: "global.banner", message: "Failed to save", type: "failed" })
      }
    })
  }

  const handleForceSave = () => {
    if (!pendingFormData) return

    setIsDuplicateModalOpen(false)

    const newFormData = new FormData()
    for (const [key, value] of pendingFormData.entries()) {
      newFormData.append(key, value)
    }
    newFormData.append("forceSave", "true")

    saveAsTransaction(newFormData)
  }

  const handleCancelDuplicate = () => {
    setIsDuplicateModalOpen(false)
    setPendingFormData(null)
    setDuplicateData(null)
  }

  const handleKeepOlder = (deleteOther: boolean) => {
    setIsDuplicateModalOpen(false)
    setPendingFormData(null)
    setDuplicateData(null)
    if (deleteOther) startTransition(() => deleteAction(file.id))
  }

  const handleKeepNewer = async (deleteOther: boolean) => {
    if (!duplicateData || !pendingFormData) return
    setIsDuplicateModalOpen(false)

    if (!deleteOther) {
      handleForceSave()
      return
    }

    setIsSaving(true)
    try {
      await deleteTransactionAction(null, duplicateData.existingTransaction.id)
      await saveAsTransaction(pendingFormData)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Failed to replace transaction")
    } finally {
      setIsSaving(false)
    }
  }

  const startAnalyze = async () => {
    setIsAnalyzing(true)
    setAnalyzeError("")
    setAnalyzeStep("Analysing...won't be long")
    try {
      const results = await requestFileAnalysis(file.id)

      if (!results.success) {
        setAnalyzeError(results.error ? results.error : "Something went wrong...")
      } else if (results.data?.splitInto) {
        // Accounts: this image held several receipts and is now one entry each. Reload the list to show them.
        showNotification({
          code: "global.banner",
          message: `Found ${results.data.splitInto} receipts in one image. Each is now its own entry.`,
          type: "success",
        })
        router.refresh()
        return
      } else {
        setHasAnalyzed(true)
        setMultipleReceipts(accounts ? 0 : (results.data?.multipleReceipts ?? 0))
        const nonEmptyFields = Object.fromEntries(
          Object.entries(results.data?.output || {}).filter(([, value]) => value !== null && value !== undefined && value !== "")
        )
        if (typeof nonEmptyFields.categoryCode === "string") {
          const allowed = picker
            ? new Set(picker.fields.flatMap((field) => [field.key, ...field.members]))
            : new Set(categories.map((category) => category.code))
          if (!allowed.has(nonEmptyFields.categoryCode)) delete nonEmptyFields.categoryCode
        }
        if (
          typeof nonEmptyFields.projectCode === "string" &&
          !projects.some((project) => project.code === nonEmptyFields.projectCode)
        ) {
          delete nonEmptyFields.projectCode
        }
        setFormData((prev) => ({ ...prev, ...nonEmptyFields }))
      }
    } catch (error) {
      console.error("Analysis failed:", error)
      setAnalyzeError(error instanceof Error ? error.message : "Analysis failed")
    } finally {
      setIsAnalyzing(false)
      setAnalyzeStep("")
    }
  }

  const startAnalyzeRef = useRef(startAnalyze)
  const autoStarted = useRef(false)
  startAnalyzeRef.current = startAnalyze

  useEffect(() => {
    if (!autoAnalyze || file.isSplitted || hasAnalyzed || autoStarted.current) return
    autoStarted.current = true
    void startAnalyzeRef.current()
  }, [autoAnalyze, file.id, file.isSplitted, hasAnalyzed])

  return (
    <>
      {file.isSplitted ? (
        <div className="flex justify-end">
          <Badge variant="outline">This file has been split up</Badge>
        </div>
      ) : (
        <Button className="w-full mb-6 py-6 text-lg" onClick={startAnalyze} disabled={isAnalyzing} data-analyze-button>
          {isAnalyzing ? (
            <>
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              <span>{analyzeStep}</span>
            </>
          ) : (
            <>
              <Brain className="mr-1 h-4 w-4" />
              <span>{hasAnalyzed ? "Analyze again" : "Analyze with AI"}</span>
            </>
          )}
        </Button>
      )}

      {multipleReceipts > 1 && (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This image seems to show {multipleReceipts} receipts. Please upload each receipt as its own image, so each one
          is claimed separately.
        </div>
      )}

      {analyzeError && (
        <div className="mb-4 flex flex-col items-start gap-2">
          <FormError>{analyzeError}</FormError>
          <Button type="button" variant="outline" size="sm" onClick={() => void startAnalyze()} disabled={isAnalyzing}>
            Retry again
          </Button>
        </div>
      )}

      <form className="space-y-4" action={saveAsTransaction}>
        <DocumentKindTag value={(formData as { documentKind?: unknown }).documentKind} />
        <input type="hidden" name="documentKind" value={String((formData as { documentKind?: unknown }).documentKind ?? "")} />
        <input type="hidden" name="fileId" value={file.id} />
        <FormInput
          title={fieldMap.name.name}
          name="name"
          value={formData.name}
          onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
          isRequired={fieldMap.name.isRequired}
        />

        {isFieldShownInForm(fieldMap.merchant) ? (
          <FormInput
            title={fieldMap.merchant.name}
            name="merchant"
            value={formData.merchant}
            onChange={(e) => setFormData((prev) => ({ ...prev, merchant: e.target.value }))}
            isRequired={fieldMap.merchant.isRequired}
          />
        ) : (
          <input type="hidden" name="merchant" value={formData.merchant} />
        )}

        {isFieldShownInForm(fieldMap.description) ? (
          <FormInput
            title={fieldMap.description.name}
            name="description"
            value={formData.description}
            onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
            isRequired={fieldMap.description.isRequired}
          />
        ) : (
          <input type="hidden" name="description" value={formData.description} />
        )}

        <div className="flex flex-wrap gap-4">
          <FormInput
            title={fieldMap.total.name}
            name="total"
            type="number"
            step="0.01"
            value={formData.total || ""}
            onChange={(e) => {
              const newValue = parseFloat(e.target.value || "0")
              if (!isNaN(newValue)) {
                setFormData((prev) => ({ ...prev, total: newValue }))
              }
            }}
            className="w-32"
            isRequired={fieldMap.total.isRequired}
          />

          {isFieldShownInForm(fieldMap.currencyCode) ? (
            <FormSelectCurrency
              title={fieldMap.currencyCode.name}
              currencies={currencies}
              name="currencyCode"
              value={formData.currencyCode}
              onValueChange={(value) => setFormData((prev) => ({ ...prev, currencyCode: value }))}
              isRequired={fieldMap.currencyCode.isRequired}
            />
          ) : (
            <input type="hidden" name="currencyCode" value={formData.currencyCode} />
          )}

          {isFieldShownInForm(fieldMap.type) ? (
            <FormSelectType
              title={fieldMap.type.name}
              name="type"
              value={formData.type}
              onValueChange={(value) => setFormData((prev) => ({ ...prev, type: value }))}
              isRequired={fieldMap.type.isRequired}
            />
          ) : (
            <input type="hidden" name="type" value={formData.type} />
          )}

          <NetAmountAfterGst
            total={formData.total}
            vat={(formData as Record<string, unknown>).vat as string | number}
            vatRate={(formData as Record<string, unknown>).vat_rate as string | number}
          />
        </div>

        {formData.total != 0 && formData.currencyCode && formData.currencyCode !== settings.default_currency && (
          <ToolWindow
            title={`Exchange rate on ${format(
              formData.issuedAt ? new Date(formData.issuedAt + "T00:00:00") : new Date(),
              "LLLL dd, yyyy"
            )}`}
          >
            <CurrencyConverterTool
              originalTotal={formData.total}
              originalCurrencyCode={formData.currencyCode}
              targetCurrencyCode={settings.default_currency}
              date={formData.issuedAt ? new Date(formData.issuedAt + "T00:00:00") : new Date()}
              onChange={(value) => setFormData((prev) => ({ ...prev, convertedTotal: value }))}
            />
            <input type="hidden" name="convertedCurrencyCode" value={settings.default_currency} />
          </ToolWindow>
        )}

        <div className="flex flex-row gap-4">
          {isFieldShownInForm(fieldMap.issuedAt) ? (
            <FormInput
              title={fieldMap.issuedAt.name}
              type="date"
              name="issuedAt"
              value={formData.issuedAt}
              onChange={(e) => setFormData((prev) => ({ ...prev, issuedAt: e.target.value }))}
              isRequired={fieldMap.issuedAt.isRequired}
            />
          ) : (
            <input type="hidden" name="issuedAt" value={formData.issuedAt} />
          )}
        </div>

        <div className="flex flex-row gap-4">
          {isFieldShownInForm(fieldMap.categoryCode) ? (
            picker ? (
              <div className="flex-1">
                <GlDepartmentPicker
                  picker={picker}
                  initialCode={formData.categoryCode}
                  title="Category"
                />
              </div>
            ) : (
              <FormSelectCategory
                title={fieldMap.categoryCode.name}
                categories={categories}
                name="categoryCode"
                value={formData.categoryCode}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, categoryCode: value }))}
                placeholder="Select Category"
                isRequired={fieldMap.categoryCode.isRequired}
              />
            )
          ) : (
            <input type="hidden" name="categoryCode" value={formData.categoryCode} />
          )}

          {projects.length > 0 &&
            (isFieldShownInForm(fieldMap.projectCode) ? (
              <FormSelectProject
                title={fieldMap.projectCode.name}
                projects={projects}
                name="projectCode"
                value={formData.projectCode}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, projectCode: value }))}
                placeholder="Select Project"
                isRequired={fieldMap.projectCode.isRequired}
              />
            ) : (
              <input type="hidden" name="projectCode" value={formData.projectCode} />
            ))}
        </div>

        {accounts && <OnBehalfFields key={file.id} {...accounts} />}

        {isFieldShownInForm(fieldMap.note) ? (
          <FormInput
            title={fieldMap.note.name}
            name="note"
            value={formData.note}
            onChange={(e) => setFormData((prev) => ({ ...prev, note: e.target.value }))}
            isRequired={fieldMap.note.isRequired}
          />
        ) : (
          <input type="hidden" name="note" value={formData.note} />
        )}

        {extraFields.map((field) =>
          isFieldShownInForm(field) ? (
            <FormInput
              key={field.code}
              type="text"
              title={field.name}
              name={field.code}
              value={formData[field.code as keyof typeof formData]}
              onChange={(e) => setFormData((prev) => ({ ...prev, [field.code]: e.target.value }))}
              isRequired={field.isRequired}
            />
          ) : (
            <input
              key={field.code}
              type="hidden"
              name={field.code}
              value={String(formData[field.code as keyof typeof formData] ?? "")}
            />
          )
        )}

        {formData.items && formData.items.length > 0 && (
          <ToolWindow title="Detected items">
            <ItemsDetectTool file={file} data={formData} />
          </ToolWindow>
        )}

        <div className="hidden">
          <input type="text" name="items" value={JSON.stringify(formData.items)} readOnly />
          <FormTextarea
            title={fieldMap.text.name}
            name="text"
            value={formData.text}
            onChange={(e) => setFormData((prev) => ({ ...prev, text: e.target.value }))}
            hideIfEmpty={!isFieldShownInForm(fieldMap.text)}
          />
        </div>

        <div className="flex justify-between gap-4 pt-6">
          <Button
            type="button"
            onClick={() => startTransition(() => deleteAction(file.id))}
            variant="destructive"
            disabled={isDeleting}
          >
            {isDeleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                Delete
              </>
            )}
          </Button>

          <SaveButton isSaving={isSaving} />
        </div>

        <div>
          {deleteState?.error && <FormError>{deleteState.error}</FormError>}
          {saveError && <FormError>{saveError}</FormError>}
        </div>
      </form>
      <DuplicateModal
        isOpen={isDuplicateModalOpen}
        onOpenChange={setIsDuplicateModalOpen}
        duplicateData={duplicateData}
        onKeepBoth={handleForceSave}
        onKeepOlder={handleKeepOlder}
        onKeepNewer={handleKeepNewer}
        onCancel={handleCancelDuplicate}
      />
    </>
  )
}
