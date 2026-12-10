import { FormTextarea } from "@/components/forms/simple"
import TransactionEditForm from "@/components/transactions/edit"
import TransactionFiles from "@/components/transactions/transaction-files"
import { Card } from "@/components/ui/card"
import { getActor, listMembers } from "@/lib/access"
import { getCurrentUser } from "@/lib/auth"
import { glFormChoices } from "@/lib/gl-options"
import { incompleteTransactionFields } from "@/lib/stats"
import { getCurrencies } from "@/models/currencies"
import { getFields } from "@/models/fields"
import { getFilesByTransactionId } from "@/models/files"
import { listDepartments, personDepartments } from "@/models/gl-departments"
import { getProjects } from "@/models/projects"
import { getSettings } from "@/models/settings"
import { getTransactionById } from "@/models/transactions"
import Link from "next/link"
import { notFound } from "next/navigation"

export default async function TransactionPage({ params }: { params: Promise<{ transactionId: string }> }) {
  const { transactionId } = await params
  const user = await getCurrentUser()
  const transaction = await getTransactionById(transactionId, user.id)
  if (!transaction) {
    notFound()
  }

  const files = await getFilesByTransactionId(transactionId, user.id)
  const actor = await getActor()
  const { options, picker } = await glFormChoices(actor)
  const currencies = await getCurrencies(user.id)
  const settings = await getSettings(user.id)
  const fields = await getFields(user.id)
  const projects = await getProjects(user.id)
  const isAccounts = actor.effectiveRole === "accounts"
  const [departments, ownerDepartments] = await Promise.all([
    listDepartments(user.id),
    personDepartments(user.id, transaction.ccUserId || transaction.submittedById || actor.user.id),
  ])
  const defaultDepartmentCode =
    (ownerDepartments.find((department) => department.isDefault) ?? ownerDepartments[0])?.code || ""
  const incompleteFields = incompleteTransactionFields(fields, transaction)

  return (
    <div className="flex flex-col md:flex-row items-stretch md:items-start justify-center gap-4 max-w-6xl">
      <Card className="w-full min-w-0 md:flex-1 flex flex-col flex-wrap justify-center items-start overflow-hidden bg-gradient-to-br from-violet-50/80 via-indigo-50/80 to-white border-violet-200/60">
        {incompleteFields.length > 0 && (
          <div className="w-full flex flex-col gap-1 rounded-md bg-yellow-50 p-5">
            <span>
              Some fields are incomplete: <strong>{incompleteFields.map((field) => field.name).join(", ")}</strong>
            </span>
            <span className="text-xs text-muted-foreground">
              You can decide which fields are required for you in{" "}
              <Link href="/settings/fields" className="underline">
                Fields settings
              </Link>
              .
            </span>
          </div>
        )}
        <div className="w-full p-5">
          <TransactionEditForm
            transaction={transaction}
            categories={options}
            picker={picker}
            currencies={currencies}
            settings={settings}
            fields={fields}
            projects={projects}
            departments={departments.map((department) => ({ code: department.code, name: department.name }))}
            defaultDepartmentCode={defaultDepartmentCode}
            isAccounts={isAccounts}
            ccPeople={isAccounts ? await listMembers() : undefined}
          />

          {transaction.text && (
            <details className="mt-10">
              <summary className="cursor-pointer text-sm font-medium">Recognized Text</summary>
              <Card className="flex items-stretch p-2 max-w-6xl">
                <div className="flex-1">
                  <FormTextarea
                    name="text"
                    defaultValue={transaction.text || ""}
                    hideIfEmpty={true}
                    className="w-full h-[400px]"
                  />
                </div>
              </Card>
            </details>
          )}
        </div>
      </Card>

      <div className="w-full md:w-1/2 md:max-w-[400px] space-y-4">
        <TransactionFiles transaction={transaction} files={files} />
      </div>
    </div>
  )
}
