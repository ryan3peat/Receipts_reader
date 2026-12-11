import CategoryDefaultForm from "@/components/settings/category-default-form"
import { GlCodesBoard } from "@/components/settings/gl-codes-board"
import { SettingsPageHeader } from "@/components/settings/page-header"
import { Separator } from "@/components/ui/separator"
import { getCurrentUser } from "@/lib/auth"
import { getCategories } from "@/models/categories"
import { getGlBoardData, listDepartments } from "@/models/gl-departments"
import { getSettings } from "@/models/settings"

export default async function CategoriesSettingsPage() {
  const user = await getCurrentUser()
  const [categories, settings, board, departments] = await Promise.all([
    getCategories(user.id),
    getSettings(user.id),
    getGlBoardData(user.id),
    listDepartments(user.id),
  ])

  return (
    <div className="space-y-8">
      <SettingsPageHeader
        title="GL codes"
        description="Cardholders see Essential Flavours GL codes for their departments. Accounts maintain Network Research (NR) code links to those EFI codes."
      />
      <GlCodesBoard data={board} hasDepartments={departments.length > 0} />
      <Separator />
      <CategoryDefaultForm settings={settings} categories={categories} />
    </div>
  )
}
