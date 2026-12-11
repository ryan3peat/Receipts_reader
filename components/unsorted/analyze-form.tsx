"use client"

import { useNotification } from "@/app/(app)/context"
import { deleteTransactionAction } from "@/app/(app)/transactions/actions"
import {
  deleteUnsortedFileAction,
  saveFileAsTransactionAction,
  splitMultipleReceiptsAction,
} from "@/app/(app)/unsorted/actions"
import { CurrencyConverterTool } from "@/components/agents/currency-converter"
import ToolWindow from "@/components/agents/tool-window"
import { FormError } from "@/components/forms/error"
import { FormSelectCategory } from "@/components/forms/select-category"
import { FormSelectCurrency } from "@/components/forms/select-currency"
import { DocumentKindTag } from "@/components/transactions/document-kind-tag"
import { GlDepartmentPicker } from "@/components/transactions/gl-department-picker"
import { LineItemsEditor } from "@/components/transactions/line-items-editor"
import { OnBehalfFields, type OnBehalfChoices } from "@/components/unsorted/on-behalf-fields"
import type { GlPicker } from "@/lib/gl-options"
import {
  calculateGstFromLineItems,
  hasSupermarketGstMarker,
  normalizeLineItems,
  type LineItem,
  type SplitMode,
} from "@/lib/line-items"
import { NetAmountAfterGst } from "@/components/forms/net-amount-after-gst"
import { FormInput, FormTextarea } from "@/components/forms/simple"
import { totalAfterManualGst } from "@/lib/gst-total"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ActionState } from "@/lib/actions"
import { requestFileAnalysis } from "@/lib/analyze-client"
import { analyzeLimiter, analyzeProgress } from "@/lib/analyze-queue"
import { isFieldShownInForm } from "@/lib/field-validation"
import { Category, Currency, Field, File, Project, Transaction } from "@/prisma/client"
import { receiptsInOutput } from "@/lib/multi-receipt"
import { format } from "date-fns"
import { ArrowDownToLine, Brain, Loader2, Split, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { startTransition, type ReactNode, useEffect, useActionState, useMemo, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
import { DuplicateModal } from "../transactions/duplicate-modal"

function SaveButton({ isSaving, disabled = false }: { isSaving: boolean; disabled?: boolean }) {
  const { pending } = useFormStatus()
  const loading = pending || isSaving

  return (
    <Button type="submit" disabled={loading || disabled} data-save-button>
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
  preview,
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
  preview?: ReactNode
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
  const isAccounts = Boolean(accounts)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isSplittingReceipts, setIsSplittingReceipts] = useState(false)
  const [detectedReceipts, setDetectedReceipts] = useState<Record<string, unknown>[]>(() =>
    receiptsInOutput(file.cachedParseResult)
  )
  const [keepAsSingle, setKeepAsSingle] = useState(false)
  const multipleReceipts = detectedReceipts.length
  const showMultiReceiptGate = multipleReceipts > 1 && (!isAccounts || !keepAsSingle)
  const [splitMode, setSplitMode] = useState<SplitMode>("percent")
  const [defaultDepartmentCode, setDefaultDepartmentCode] = useState<string>(() => {
    if (accounts) {
      return (accounts.defaultCcUserId && accounts.homeByPerson[accounts.defaultCcUserId]) || ""
    }
    return (picker?.departments.find((department) => department.isDefault) ?? picker?.departments[0])?.code || ""
  })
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
  // GST amount is edited in the financials row; keep other extras (e.g. GST rate) below.
  const extraFields = useMemo(
    () => allExtraFields.filter((field) => field.code !== "documentKind" && field.code !== "vat"),
    [allExtraFields]
  )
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
      items: [] as LineItem[],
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
    const receiptDefaultGst =
      Number((merged as Record<string, unknown>).vat) > 0 || Number((merged as Record<string, unknown>).vat_rate) === 10
    merged.items = normalizeLineItems(merged.items, {
      categoryCode: String(merged.categoryCode || ""),
      departmentCode: defaultDepartmentCode,
      currencyCode: String(merged.currencyCode || settings.default_currency || "AUD"),
      receiptDefaultGst,
    })
    return merged
  }, [file.filename, settings, allExtraFields, file.cachedParseResult, categories, projects, defaultDepartmentCode])
  const [formData, setFormData] = useState(initialFormState)

  const departments = useMemo(
    () => accounts?.departments ?? picker?.departments ?? [],
    [accounts, picker]
  )
  const glOptions = useMemo(
    () =>
      picker
        ? picker.fields.map((field) => ({ code: field.key, name: field.name }))
        : categories.map((category) => ({ code: category.code, name: category.name })),
    [picker, categories]
  )

  const handleItemsChange = (nextItems: LineItem[]) => {
    const prevItems = (formData.items || []) as LineItem[]
    const gstChanged = nextItems.some((item, idx) => item.hasGst !== prevItems[idx]?.hasGst)
    setFormData((prev) => {
      if (!gstChanged) return { ...prev, items: nextItems }
      const nextVat = calculateGstFromLineItems(nextItems)
      return {
        ...prev,
        items: nextItems,
        vat: nextVat.toFixed(2),
        vat_rate: nextItems.some((item) => item.hasGst) ? "10" : "0",
      }
    })
  }

  const handleSplitMultipleReceipts = async () => {
    setIsSplittingReceipts(true)
    setAnalyzeError("")
    try {
      const result = await splitMultipleReceiptsAction(file.id)
      if (result.success) {
        showNotification({
          code: "global.banner",
          message: `Split into ${result.data} separate transactions.`,
          type: "success",
        })
        router.refresh()
      } else {
        const message = result.error || "Failed to split receipts"
        setAnalyzeError(message)
        showNotification({
          code: "global.banner",
          message,
          type: "failed",
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to split receipts"
      setAnalyzeError(message)
      showNotification({
        code: "global.banner",
        message,
        type: "failed",
      })
    } finally {
      setIsSplittingReceipts(false)
    }
  }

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
      } else {
        setHasAnalyzed(true)
        const foundReceipts = receiptsInOutput(results.data?.output)
        const detectedMulti = results.data?.multipleReceipts ?? foundReceipts.length
        setDetectedReceipts(
          foundReceipts.length > 1
            ? foundReceipts
            : detectedMulti > 1
              ? Array.from({ length: detectedMulti }, () => ({}))
              : []
        )
        setKeepAsSingle(false)
        if (detectedMulti > 1) {
          showNotification({
            code: "global.banner",
            message: isAccounts
              ? `Detected ${detectedMulti} receipts in one image. You can split them into separate transactions.`
              : `This image contains ${detectedMulti} receipts. Please upload each receipt as an individual image.`,
            type: isAccounts ? "success" : "failed",
          })
        }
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
        setFormData((prev) => {
          const next = { ...prev, ...nonEmptyFields }
          if (Array.isArray(nonEmptyFields.items) && nonEmptyFields.items.length > 0) {
            const receiptDefaultGst =
              Number((next as Record<string, unknown>).vat) > 0 ||
              Number((next as Record<string, unknown>).vat_rate) === 10
            const normalized = normalizeLineItems(nonEmptyFields.items, {
              categoryCode: String(next.categoryCode || ""),
              departmentCode: defaultDepartmentCode,
              currencyCode: String(next.currencyCode || settings.default_currency || "AUD"),
              receiptDefaultGst,
            })
            next.items = normalized
            const merchantText = String(next.merchant || next.name || "").toLowerCase()
            const isSupermarket = /woolworth|coles|iga\b/.test(merchantText)
            const hasTaxMarker = isSupermarket && normalized.some((item) => hasSupermarketGstMarker(item.name))
            if (hasTaxMarker) {
              const calculatedVat = calculateGstFromLineItems(normalized)
              ;(next as Record<string, unknown>).vat = calculatedVat.toFixed(2)
              ;(next as Record<string, unknown>).vat_rate = normalized.some((item) => item.hasGst) ? "10" : "0"
            }
          }
          return next
        })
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
      {showMultiReceiptGate ? (
        <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] gap-5 items-start">
          {preview && <div className="w-full">{preview}</div>}
          <div className="w-full space-y-4">
            {file.isSplitted ? (
              <div className="flex justify-end">
                <Badge variant="outline">This file has been split up</Badge>
              </div>
            ) : (
              <Button className="w-full py-5 text-base" onClick={startAnalyze} disabled={isAnalyzing} data-analyze-button>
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

            {multipleReceipts > 1 && !isAccounts && (
              <div className="space-y-3 rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900">
                <div className="font-semibold">
                  {multipleReceipts} separate receipts detected in one image
                </div>
                <p>
                  Please delete this upload and upload each receipt as its own individual image (you can still select and
                  upload multiple individual images at once).
                </p>
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    onClick={() => startTransition(() => deleteAction(file.id))}
                    variant="destructive"
                    size="sm"
                    disabled={isDeleting}
                  >
                    {isDeleting ? (
                      <>
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        Deleting...
                      </>
                    ) : (
                      <>
                        <Trash2 className="mr-1 h-4 w-4" />
                        Delete upload
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {multipleReceipts > 1 && isAccounts && !keepAsSingle && (
              <div className="space-y-3 rounded-md border border-indigo-300 bg-indigo-50 p-4 text-sm text-indigo-950">
                <div className="font-semibold">
                  Step 1: Split {multipleReceipts} detected receipts before coding
                </div>
                <p className="text-indigo-900/90">
                  AI found {multipleReceipts} distinct receipts in this scan. Split them into separate transactions first,
                  then choose whole-bill % or line-item coding on each receipt.
                </p>
                {detectedReceipts.some((r) => Boolean(r.merchant || r.name || r.total)) && (
                  <div className="overflow-x-auto rounded border border-indigo-200 bg-white">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b bg-indigo-50/70 text-left text-indigo-900">
                          <th className="px-3 py-1.5">#</th>
                          <th className="px-3 py-1.5">Merchant</th>
                          <th className="px-3 py-1.5">Date</th>
                          <th className="px-3 py-1.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-indigo-100">
                        {detectedReceipts.map((r, index) => (
                          <tr key={index}>
                            <td className="px-3 py-1.5">{index + 1}</td>
                            <td className="px-3 py-1.5 font-medium">
                              {String(r.merchant || r.name || `Receipt ${index + 1}`)}
                            </td>
                            <td className="px-3 py-1.5">{String(r.issuedAt || "")}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">
                              {typeof r.total === "number" ? `$${r.total.toFixed(2)}` : String(r.total || "")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    onClick={() => void handleSplitMultipleReceipts()}
                    disabled={isSplittingReceipts}
                  >
                    {isSplittingReceipts ? (
                      <>
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        Splitting...
                      </>
                    ) : (
                      <>
                        <Split className="mr-1 h-4 w-4" />
                        Split into {multipleReceipts} separate transactions
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setKeepAsSingle(true)}
                    disabled={isSplittingReceipts}
                  >
                    Keep as 1 transaction
                  </Button>
                </div>
              </div>
            )}

            {analyzeError && (
              <div className="flex flex-col items-start gap-2">
                <FormError>{analyzeError}</FormError>
                <Button type="button" variant="outline" size="sm" onClick={() => void startAnalyze()} disabled={isAnalyzing}>
                  Retry again
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : (
      <form className="space-y-5" action={saveAsTransaction}>
        <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] gap-5 items-start">
          {preview && <div className="w-full">{preview}</div>}
          <div className="w-full space-y-4">
            {file.isSplitted ? (
              <div className="flex justify-end">
                <Badge variant="outline">This file has been split up</Badge>
              </div>
            ) : (
              <Button className="w-full py-5 text-base" onClick={startAnalyze} disabled={isAnalyzing} data-analyze-button type="button">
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

            {analyzeError && (
              <div className="flex flex-col items-start gap-2">
                <FormError>{analyzeError}</FormError>
                <Button type="button" variant="outline" size="sm" onClick={() => void startAnalyze()} disabled={isAnalyzing}>
                  Retry again
                </Button>
              </div>
            )}

            <DocumentKindTag value={(formData as { documentKind?: unknown }).documentKind} />
            <input type="hidden" name="documentKind" value={String((formData as { documentKind?: unknown }).documentKind ?? "")} />
            <input type="hidden" name="fileId" value={file.id} />
            <input type="hidden" name="description" value={formData.description || formData.name} />
            <input type="hidden" name="type" value={formData.type} />
            <input type="hidden" name="projectCode" value={formData.projectCode} />

            {accounts ? (
              <OnBehalfFields
                key={file.id}
                {...accounts}
                hideDepartmentSplit={splitMode === "line_items" && formData.items.length > 0}
                onHomeDepartmentChange={(code) => setDefaultDepartmentCode(code || "")}
              >
                {({ ccUser, departmentSplit }) => (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                      {ccUser}
                    </div>

                    <FormInput
                      title={fieldMap.name.name}
                      name="name"
                      value={formData.name}
                      onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                      isRequired={fieldMap.name.isRequired}
                    />

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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

                      <NetAmountAfterGst
                        title="Net Amount"
                        className="w-full"
                        total={formData.total}
                        vat={(formData as Record<string, unknown>).vat as string | number}
                        vatRate={(formData as Record<string, unknown>).vat_rate as string | number}
                      />

                      {isFieldShownInForm(fieldMap.vat) ? (
                        <FormInput
                          title="GST"
                          name="vat"
                          type="number"
                          step="0.01"
                          value={String((formData as Record<string, unknown>).vat ?? "")}
                          onChange={(e) => {
                            const nextVat = e.target.value
                            setFormData((prev) => {
                              const prevRecord = prev as Record<string, unknown>
                              return {
                                ...prev,
                                vat: nextVat,
                                total: totalAfterManualGst(
                                  prev.total,
                                  prevRecord.vat as string | number,
                                  prevRecord.vat_rate as string | number,
                                  nextVat
                                ),
                              }
                            })
                          }}
                          isRequired={fieldMap.vat.isRequired}
                        />
                      ) : (
                        <input
                          type="hidden"
                          name="vat"
                          value={String((formData as Record<string, unknown>).vat ?? "")}
                        />
                      )}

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
                        isRequired={fieldMap.total.isRequired}
                      />
                    </div>

                    {formData.total != 0 &&
                      formData.currencyCode &&
                      formData.currencyCode !== settings.default_currency && (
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

                    {isFieldShownInForm(fieldMap.categoryCode) ? (
                      <FormSelectCategory
                        title={fieldMap.categoryCode.name}
                        categories={categories}
                        name="categoryCode"
                        value={formData.categoryCode}
                        onValueChange={(value) => setFormData((prev) => ({ ...prev, categoryCode: value }))}
                        placeholder="Select GL Code"
                        isRequired={fieldMap.categoryCode.isRequired}
                      />
                    ) : (
                      <input type="hidden" name="categoryCode" value={formData.categoryCode} />
                    )}

                    {departmentSplit}

                    {extraFields.map((field) =>
                      isFieldShownInForm(field) ? (
                        <FormInput
                          key={field.code}
                          type="text"
                          title={field.name}
                          name={field.code}
                          value={String(formData[field.code as keyof typeof formData] ?? "")}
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
                  </>
                )}
              </OnBehalfFields>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                </div>

                <FormInput
                  title={fieldMap.name.name}
                  name="name"
                  value={formData.name}
                  onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                  isRequired={fieldMap.name.isRequired}
                />

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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

                  <NetAmountAfterGst
                    title="Net Amount"
                    className="w-full"
                    total={formData.total}
                    vat={(formData as Record<string, unknown>).vat as string | number}
                    vatRate={(formData as Record<string, unknown>).vat_rate as string | number}
                  />

                  {isFieldShownInForm(fieldMap.vat) ? (
                    <FormInput
                      title="GST"
                      name="vat"
                      type="number"
                      step="0.01"
                      value={String((formData as Record<string, unknown>).vat ?? "")}
                      onChange={(e) => {
                        const nextVat = e.target.value
                        setFormData((prev) => {
                          const prevRecord = prev as Record<string, unknown>
                          return {
                            ...prev,
                            vat: nextVat,
                            total: totalAfterManualGst(
                              prev.total,
                              prevRecord.vat as string | number,
                              prevRecord.vat_rate as string | number,
                              nextVat
                            ),
                          }
                        })
                      }}
                      isRequired={fieldMap.vat.isRequired}
                    />
                  ) : (
                    <input
                      type="hidden"
                      name="vat"
                      value={String((formData as Record<string, unknown>).vat ?? "")}
                    />
                  )}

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
                    isRequired={fieldMap.total.isRequired}
                  />
                </div>

                {formData.total != 0 &&
                  formData.currencyCode &&
                  formData.currencyCode !== settings.default_currency && (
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

                {isFieldShownInForm(fieldMap.categoryCode) ? (
                  picker ? (
                    <GlDepartmentPicker
                      picker={picker}
                      initialCode={formData.categoryCode}
                      title="GL Code"
                      hideDepartmentSplit={splitMode === "line_items" && formData.items.length > 0}
                    />
                  ) : (
                    <FormSelectCategory
                      title={fieldMap.categoryCode.name}
                      categories={categories}
                      name="categoryCode"
                      value={formData.categoryCode}
                      onValueChange={(value) => setFormData((prev) => ({ ...prev, categoryCode: value }))}
                      placeholder="Select GL Code"
                      isRequired={fieldMap.categoryCode.isRequired}
                    />
                  )
                ) : (
                  <input type="hidden" name="categoryCode" value={formData.categoryCode} />
                )}

                {extraFields.map((field) =>
                  isFieldShownInForm(field) ? (
                    <FormInput
                      key={field.code}
                      type="text"
                      title={field.name}
                      name={field.code}
                      value={String(formData[field.code as keyof typeof formData] ?? "")}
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
              </>
            )}
          </div>
        </div>

        {formData.items && formData.items.length > 0 && (
          <ToolWindow title="Cost allocation & line items">
            <LineItemsEditor
              items={formData.items as LineItem[]}
              currencyCode={formData.currencyCode || settings.default_currency || "AUD"}
              glOptions={glOptions}
              departments={departments}
              defaultDepartmentCode={defaultDepartmentCode}
              defaultCategoryCode={formData.categoryCode}
              canEditGst={isAccounts}
              splitMode={splitMode}
              onSplitModeChange={setSplitMode}
              onChange={handleItemsChange}
            />
          </ToolWindow>
        )}

        <div className="hidden">
          <input type="text" name="items" value={JSON.stringify(formData.items)} readOnly />
          <input
            type="text"
            name="splitMode"
            value={formData.items && formData.items.length > 0 ? splitMode : "percent"}
            readOnly
          />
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

          <SaveButton isSaving={isSaving} disabled={!isAccounts && multipleReceipts > 1} />
        </div>

        <div>
          {deleteState?.error && <FormError>{deleteState.error}</FormError>}
          {saveError && <FormError>{saveError}</FormError>}
        </div>
      </form>
      )}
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
