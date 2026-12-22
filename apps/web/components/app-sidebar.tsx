'use client'
import {
  BotIcon,
  CalendarClockIcon,
  FingerprintIcon,
  GavelIcon,
  HistoryIcon,
  HouseIcon,
  Link2Icon,
  MessageSquareLockIcon,
  MessagesSquareIcon,
  RadarIcon,
  ReceiptIcon,
  ScaleIcon,
  UsersIcon,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { NavUser } from '@/components/nav-user'
import { Mark } from '@/components/pieces'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'

const GROUPS = [
  { label: 'Menu', items: [{ title: 'Overview', href: '/app', icon: HouseIcon }] },
  {
    label: 'ai-guard',
    items: [
      { title: 'Chat', href: '/app/chat', icon: MessagesSquareIcon },
      { title: 'One-off task', href: '/app/ask', icon: MessageSquareLockIcon },
    ],
  },
  {
    label: 'ops-guard',
    items: [
      { title: 'Payments', href: '/app/payments', icon: GavelIcon },
      { title: 'Payroll', href: '/app/payroll', icon: UsersIcon },
      { title: 'Invoices', href: '/app/invoices', icon: ReceiptIcon },
      { title: 'Payment links', href: '/app/links', icon: Link2Icon },
      { title: 'Schedules', href: '/app/schedules', icon: CalendarClockIcon },
      { title: 'Policy', href: '/app/policy', icon: ScaleIcon },
    ],
  },
  { label: 'sec-guard', items: [{ title: 'Scan code', href: '/app/scan', icon: RadarIcon }] },
  {
    label: 'Account',
    items: [
      { title: 'Identity', href: '/app/identity', icon: FingerprintIcon },
      { title: 'Agents', href: '/app/agents', icon: BotIcon },
      { title: 'History', href: '/app/history', icon: HistoryIcon },
    ],
  },
]

export const CRUMBS: Record<string, [group: string, title: string]> = Object.fromEntries(
  GROUPS.flatMap(g => g.items.map(i => [i.href, [g.label === 'Menu' ? 'Thrue-Term' : g.label, i.title]])),
)

export function AppSidebar() {
  const path = usePathname()
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar title="Menu" description="Thrue-Term" closeLabel="Close menu">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="Thrue-Term">
              <Link href="/">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-cobalt text-white">
                  <Mark className="h-4" />
                </span>
                <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">Thrue-Term</span>
                  <span className="truncate font-mono text-[10px] tracking-wide text-sidebar-foreground/60 uppercase">T3N testnet</span>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {GROUPS.map(g => (
          <SidebarGroup key={g.label}>
            <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
            <SidebarMenu>
              {g.items.map(({ title, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild tooltip={title} isActive={path === href} className="text-sidebar-foreground/85">
                    <Link href={href} aria-current={path === href ? 'page' : undefined} onClick={() => setOpenMobile(false)}>
                      <Icon />
                      <span>{title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail label="Toggle sidebar" />
    </Sidebar>
  )
}
