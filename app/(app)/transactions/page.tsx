import { getActor, listMembers } from "@/lib/access"
import { ExportTransactionsDialog } from "@/components/export/transactions"
import { UploadButton } from "@/components/files/upload-button"
import { TransactionSearchAndFilters } from "@/components/transactions/filters"
import { StatusFilter } from "@/components/transactions/status-filter"
import { SubmitterFilter } from "@/components/transactions/submitter-filter"
import { TransactionList } from "@/components/transactions/list"
import { NewTransactionDialog } from "@/components/transactions/new"
import { Pagination } from "@/components/transactions/pagination"
import { getCurrentUser } from "@/lib/auth"
import { getCategories } from "@/models/categories"
import { OWNER_FIELD_CODES } from "@/models/defaults-data"
import { getFields } from "@/models/fields"
import { getProjects } from "@/models/projects"
import { getTransactions, TransactionFilters } from "@/models/transactions"
import { Download, Plus, Upload } from "lucide-react"
import { Metadata } from "next"
import { redirect } from "next/navigation"

export const metadata: Metadata = {
  title: "Transactions",
  description: "Manage your transactions",
}

const TRANSACTIONS_PER_PAGE = 500

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<TransactionFilters> }) {
  const { page, ...filters } = await searchParams
  const [user, actor] = await Promise.all([getCurrentUser(), getActor()])
  // realRole keeps Accounts tools (owner column, filters) visible even in User View.
  const isAccounts = actor.realRole === "accounts"
  const [{ transactions, total }, categories, projects, allFields, people] = await Promise.all([
    getTransactions(user.id, filters, {
      limit: TRANSACTIONS_PER_PAGE,
      offset: ((page ?? 1) - 1) * TRANSACTIONS_PER_PAGE,
    }),
    getCategories(user.id),
    getProjects(user.id),
    getFields(user.id),
    isAccounts ? listMembers() : Promise.resolve([]),
  ])

  // CC User and Submitted By are Accounts tools, so cardholders never see them as columns or choices.
  const fields = isAccounts ? allFields : allFields.filter((field) => !OWNER_FIELD_CODES.has(field.code))

  // Reset page if user clicks a filter and no transactions are found
  if (page && page > 1 && transactions.length === 0) {
    const params = new URLSearchParams(filters as Record<string, string>)
    redirect(`?${params.toString()}`)
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2 mb-8">
        <h2 className="flex flex-row gap-3 md:gap-5">
          <span className="text-3xl font-bold tracking-tight">Transactions</span>
          <span className="text-3xl tracking-tight opacity-20">{total}</span>
        </h2>
        <div className="flex gap-2">
          {isAccounts && (
            <ExportTransactionsDialog
              fields={fields.filter((field) => !OWNER_FIELD_CODES.has(field.code))}
              categories={categories}
              projects={projects}
              people={people}
              total={total}
            >
              <Download /> <span className="hidden md:block">Export</span>
            </ExportTransactionsDialog>
          )}
          <NewTransactionDialog>
            <Plus /> <span className="hidden md:block">Add Transaction</span>
          </NewTransactionDialog>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <TransactionSearchAndFilters categories={categories} projects={projects} fields={fields} />
        </div>
        {isAccounts && (
          <div className="flex w-full flex-wrap gap-4 md:w-auto">
            <SubmitterFilter people={people} />
            <StatusFilter />
          </div>
        )}
      </div>

      <main>
        <TransactionList
          transactions={transactions}
          fields={fields}
          showOwners={isAccounts}
          showStatus={isAccounts}
          layoutKey={actor.user.id}
        />

        {total > TRANSACTIONS_PER_PAGE && <Pagination totalItems={total} itemsPerPage={TRANSACTIONS_PER_PAGE} />}

        {transactions.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 h-full min-h-[400px]">
            <p className="text-muted-foreground">
              You don&apos;t seem to have any transactions yet. Let&apos;s start and create the first one!
            </p>
            <div className="flex flex-row gap-5 mt-8">
              <UploadButton>
                <Upload /> Analyze New Invoice
              </UploadButton>
              <NewTransactionDialog>
                <Plus />
                Add Manually
              </NewTransactionDialog>
            </div>
          </div>
        )}
      </main>
    </>
  )
}
