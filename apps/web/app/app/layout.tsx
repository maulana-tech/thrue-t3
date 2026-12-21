import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import { AppShell } from '@/components/app-shell'
import { SIDEBAR_COOKIE } from '@/components/ui/sidebar'

export const metadata: Metadata = { title: 'App' }

export default async function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell sidebarOpen={(await cookies()).get(SIDEBAR_COOKIE)?.value !== 'false'}>{children}</AppShell>
}
