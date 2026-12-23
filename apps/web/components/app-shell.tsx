'use client'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { AppSidebar, CRUMBS } from '@/components/app-sidebar'
import { Banner } from '@/components/pieces'
import { SessionGate, useSession } from '@/components/session'
import { ThemeToggle } from '@/components/theme'
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Separator } from '@/components/ui/separator'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { WalletLoginProvider } from '@/components/wallet-login'

export function AppShell({ children, sidebarOpen }: { children: ReactNode; sidebarOpen: boolean }) {
  return (
    <WalletLoginProvider>
      <SessionGate>
        <SidebarProvider data-app-shell defaultOpen={sidebarOpen}>
          <AppSidebar />
          <Content>{children}</Content>
        </SidebarProvider>
      </SessionGate>
    </WalletLoginProvider>
  )
}

function Content({ children }: { children: ReactNode }) {
  const { preview } = useSession()
  const path = usePathname()
  const crumb = CRUMBS[path]
  // the chat fills the page and shows its own notices
  const full = path === '/app/chat'
  return (
    <SidebarInset>
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur-md">
        <SidebarTrigger className="-ml-1" label="Toggle sidebar" />
        <Separator orientation="vertical" className="mr-1 data-vertical:h-4 data-vertical:self-auto" />
        {crumb && (
          <Breadcrumb className="min-w-0" aria-label="Where you are">
            <BreadcrumbList className="flex-nowrap">
              <BreadcrumbItem className="hidden truncate md:inline-flex">{crumb[0]}</BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
              <BreadcrumbItem>
                <BreadcrumbPage>{crumb[1]}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        )}
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>
      {full ? (
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      ) : (
        <main className="mx-auto grid w-full max-w-7xl flex-1 content-start gap-6 px-4 py-8 md:px-8">
          {preview && (
            <Banner tone="warn" role="status">
              Preview with sample data. Nothing you see is real, nothing is sent, and the forms are locked.
            </Banner>
          )}
          {children}
        </main>
      )}
    </SidebarInset>
  )
}
