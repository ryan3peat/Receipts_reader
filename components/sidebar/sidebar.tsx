"use client"

import { useNotification } from "@/app/(app)/context"
import { UploadButton } from "@/components/files/upload-button"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { AccessToggles } from "@/components/sidebar/access-toggles"
import { UserProfile } from "@/lib/auth"
import config from "@/lib/config"
import {
  ClockArrowUp,
  Coins,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  FormInput,
  House,
  Import,
  LogOut,
  Sparkles,
  Tags,
  Upload,
  User,
  Users,
} from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect } from "react"
import { Blinker } from "./blinker"
import { SidebarMenuItemWithHighlight } from "./sidebar-item"
import SidebarUser from "./sidebar-user"

type SidebarApp = {
  id: string
  name: string
  icon: string
}

const settingsItems = [
  { title: "People", href: "/settings/users", icon: User },
  { title: "LLM settings", href: "/settings/llm", icon: Sparkles },
  { title: "Fields", href: "/settings/fields", icon: FormInput },
  { title: "GL codes", href: "/settings/categories", icon: Tags },
  { title: "Projects", href: "/settings/projects", icon: FolderKanban },
  { title: "Currencies", href: "/settings/currencies", icon: Coins },
  { title: "Backup & Restore", href: "/settings/backups", icon: DatabaseBackup },
]

export function AppSidebar({
  profile,
  unsortedFilesCount,
  isSelfHosted,
  apps,
  showSettings,
  showUserView,
  loginRequired,
  userView,
  signedInAs,
}: {
  profile: UserProfile
  unsortedFilesCount: number
  isSelfHosted: boolean
  apps: SidebarApp[]
  showSettings: boolean
  showUserView: boolean
  loginRequired: boolean
  userView: boolean
  signedInAs?: string
}) {
  const { open, setOpenMobile } = useSidebar()
  const pathname = usePathname()
  const closeMobile = () => setOpenMobile(false)
  const { notification } = useNotification()
  const accountTitle = config.app.title
  const versionLabel = `Version ${config.app.version}`
  const accountSubtitle = isSelfHosted
    ? versionLabel
    : [profile.name || profile.email, versionLabel].filter(Boolean).join(" · ")

  // Hide sidebar on mobile when clicking an item
  useEffect(() => {
    setOpenMobile(false)
  }, [pathname, setOpenMobile])

  return (
    <>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <Link href="/" className="flex min-w-0 items-center gap-2" onClick={closeMobile}>
            <Image src="/logo/256.png" alt="Logo" className="h-10 w-10 shrink-0 rounded-lg" width={40} height={40} />
            <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-semibold text-base text-black">{accountTitle}</span>
              <span className="truncate text-xs text-muted-foreground">{accountSubtitle}</span>
            </div>
          </Link>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <UploadButton className="w-full mt-4 mb-2">
              <Upload className="h-4 w-4" />
              {open ? <span>Upload</span> : ""}
            </UploadButton>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItemWithHighlight href="/dashboard">
                  <SidebarMenuButton asChild>
                    <Link href="/dashboard" onClick={closeMobile}>
                      <House />
                      <span>Home</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItemWithHighlight>

                <SidebarMenuItemWithHighlight href="/transactions">
                  <SidebarMenuButton asChild>
                    <Link href="/transactions" prefetch onClick={closeMobile}>
                      <FileText />
                      <span>Transactions</span>
                      {notification && notification.code === "sidebar.transactions" && notification.message && (
                        <Blinker />
                      )}
                      <span></span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItemWithHighlight>

                <SidebarMenuItemWithHighlight href="/unsorted">
                  <SidebarMenuButton asChild>
                    <Link href="/unsorted" onClick={closeMobile}>
                      <ClockArrowUp />
                      <span>Unsorted</span>
                      {unsortedFilesCount > 0 && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                          {unsortedFilesCount}
                        </span>
                      )}
                      {notification && notification.code === "sidebar.unsorted" && notification.message && <Blinker />}
                      <span></span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItemWithHighlight>

                {showSettings && (
                  <SidebarMenuItemWithHighlight href="/sap">
                    <SidebarMenuButton asChild>
                      <Link href="/sap" onClick={closeMobile}>
                        <FileSpreadsheet />
                        <span>Reconciliations</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItemWithHighlight>
                )}

                {showSettings && (
                  <SidebarMenuItemWithHighlight href="/employees">
                    <SidebarMenuButton asChild>
                      <Link href="/employees" onClick={closeMobile}>
                        <Users />
                        <span>Employees</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItemWithHighlight>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          {apps.length > 0 && (
            <SidebarGroup>
              <SidebarGroupLabel>Apps</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {apps.map((app) => (
                    <SidebarMenuItemWithHighlight key={app.id} href={`/apps/${app.id}`}>
                      <SidebarMenuButton asChild>
                        <Link href={`/apps/${app.id}`} onClick={closeMobile}>
                          <span className="text-base leading-none">{app.icon}</span>
                          <span>{app.name}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItemWithHighlight>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}

          {showSettings && (
          <SidebarGroup>
            <SidebarGroupLabel>Settings</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {settingsItems.map((item) => (
                  <SidebarMenuItemWithHighlight key={item.href} href={item.href}>
                    <SidebarMenuButton asChild>
                      <Link href={item.href} onClick={closeMobile}>
                        <item.icon />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItemWithHighlight>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          )}
        </SidebarContent>
        <SidebarRail />
        <SidebarFooter>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {showSettings && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild>
                    <Link href="/import/csv" onClick={closeMobile}>
                      <Import />
                      Import from CSV
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                )}
                {!open && (
                  <SidebarMenuItem>
                    <SidebarTrigger />
                  </SidebarMenuItem>
                )}
              </SidebarMenu>
              {showUserView && (
                <AccessToggles userView={userView} />
              )}
            </SidebarGroupContent>
          </SidebarGroup>
          {loginRequired && (
            <SidebarGroup>
              <SidebarGroupContent>
                {signedInAs && (
                  <p className="truncate px-2 pb-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                    Signed in as {signedInAs}
                  </p>
                )}
                {/* A plain form post, so logging out works even if the page scripts have not loaded. */}
                <form action="/sign-out" method="post">
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton type="submit" tooltip="Log out">
                        <LogOut />
                        <span>Log out</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </form>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
          {!isSelfHosted && (
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarUser profile={profile} isSelfHosted={isSelfHosted} />
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarFooter>
      </Sidebar>
    </>
  )
}
