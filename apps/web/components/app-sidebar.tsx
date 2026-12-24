'use client'
import {
  BotIcon,
  CalendarClockIcon,
  CreditCardIcon,
  EyeOffIcon,
  FingerprintIcon,
  FolderLockIcon,
  HistoryIcon,
  HouseIcon,
  Link2Icon,
  MessageSquareLockIcon,
  MessagesSquareIcon,
  RadarIcon,
  ReceiptIcon,
  ScaleIcon,
  SendIcon,
  SirenIcon,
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

type Item = { title: string; href: string; icon: typeof HouseIcon; hint: string; soon?: boolean }

/** Grouped by what a person came to do; the guard behind each page is named on the page itself. */
const GROUPS: { label: string; items: Item[] }[] = [
  { label: '', items: [{ title: 'Overview', href: '/app', icon: HouseIcon, hint: 'What the guards did for you' }] },
  {
    label: 'Ask AI',
    items: [
      { title: 'Chat', href: '/app/chat', icon: MessagesSquareIcon, hint: 'Talk to a model, private words hidden' },
      { title: 'Quick task', href: '/app/ask', icon: MessageSquareLockIcon, hint: 'One question, one answer, nothing kept' },
      { title: 'Documents', href: '/app/documents', icon: FolderLockIcon, hint: 'Texts kept sealed, to use again' },
    ],
  },
  {
    label: 'Pay',
    items: [
      { title: 'Payments', href: '/app/payments', icon: SendIcon, hint: 'Check a payment and approve the held ones' },
      { title: 'Payroll', href: '/app/payroll', icon: UsersIcon, hint: 'Pay your team in one run' },
      { title: 'Cards', href: '/app/cards', icon: CreditCardIcon, hint: 'Company cards with budgets and limits' },
      { title: 'Scheduled', href: '/app/schedules', icon: CalendarClockIcon, hint: 'Payments that repeat' },
    ],
  },
  {
    label: 'Get paid',
    items: [
      { title: 'Invoices', href: '/app/invoices', icon: ReceiptIcon, hint: 'Bill a customer, paid once' },
      { title: 'Payment links', href: '/app/links', icon: Link2Icon, hint: 'A link anyone can pay' },
    ],
  },
  {
    label: 'Protect',
    items: [
      { title: 'Payment rules', href: '/app/policy', icon: ScaleIcon, hint: 'Limits, allowlist and approvals' },
      { title: 'Hidden words', href: '/app/words', icon: EyeOffIcon, hint: 'Names the model must never see' },
      { title: 'Scan code', href: '/app/scan', icon: RadarIcon, hint: 'Find leaked keys and personal data' },
      { title: 'Watchdog', href: '/app/watchdog', icon: SirenIcon, hint: 'Alerts for you or your SOC, coming soon', soon: true },
    ],
  },
  {
    label: 'Account',
    items: [
      { title: 'Identity', href: '/app/identity', icon: FingerprintIcon, hint: 'Your profile, wallets and proofs' },
      { title: 'Agents', href: '/app/agents', icon: BotIcon, hint: 'Agents that act for you' },
      { title: 'Activity', href: '/app/history', icon: HistoryIcon, hint: 'Every call, without its content' },
    ],
  },
]

/** The page header label of each page: the group it sits in. */
export const SECTION: Record<string, string> = Object.fromEntries(GROUPS.flatMap(g => g.items.map(i => [i.href, g.label || 'Thrue-T3'])))

export const CRUMBS: Record<string, [group: string, title: string]> = Object.fromEntries(
  GROUPS.flatMap(g => g.items.map(i => [i.href, [g.label || 'Thrue-T3', i.title]])),
)

export function AppSidebar() {
  const path = usePathname()
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar title="Menu" description="Thrue-T3" closeLabel="Close menu">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="Thrue-T3">
              <Link href="/">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-cobalt text-white">
                  <Mark className="h-4" />
                </span>
                <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">Thrue-T3</span>
                  <span className="truncate font-mono text-[10px] tracking-wide text-sidebar-foreground/60 uppercase">T3N testnet</span>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {GROUPS.map(g => (
          <SidebarGroup key={g.label || 'home'}>
            {g.label && <SidebarGroupLabel>{g.label}</SidebarGroupLabel>}
            <SidebarMenu>
              {g.items.map(({ title, href, icon: Icon, hint, soon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild tooltip={`${title}: ${hint}`} isActive={path === href} className="text-sidebar-foreground/85">
                    <Link href={href} aria-current={path === href ? 'page' : undefined} onClick={() => setOpenMobile(false)}>
                      <Icon />
                      <span>{title}</span>
                      {soon && (
                        <span className="ml-auto rounded-full border border-sidebar-foreground/15 px-1.5 font-mono text-[9px] tracking-wider text-sidebar-foreground/60 uppercase group-data-[collapsible=icon]:hidden">
                          Soon
                        </span>
                      )}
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
