'use client'
import {
  ArrowLeftIcon,
  BookOpenIcon,
  BotIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  LogOutIcon,
  UserRoundIcon,
  WalletIcon,
} from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { ConnectWallet } from '@/components/connect-wallet'
import { useSession } from '@/components/session'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { toast } from '@/components/ui/toast'

export function NavUser() {
  const { did, preview, signOut, connectWallet, backToTrial } = useSession()
  const [connecting, setConnecting] = useState(false)
  const { isMobile, setOpenMobile } = useSidebar()
  const [copied, setCopied] = useState(false)
  const close = () => setOpenMobile(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(did)
      toast.ok('DID copied')
      setCopied(true)
    } catch {
      // the DID is shown in full above the button, so it can still be selected
      setCopied(false)
    }
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu onOpenChange={() => setCopied(false)}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground">
                <UserRoundIcon className="size-4" />
              </span>
              <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{preview ? 'Preview' : 'Your account'}</span>
                <span className="truncate font-mono text-[10px] opacity-60">
                  {preview ? 'sample data' : `${did.slice(0, 14)}…${did.slice(-4)}`}
                </span>
              </span>
              <ChevronsUpDownIcon className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-72" side={isMobile ? 'bottom' : 'right'} align="end" sideOffset={4}>
            <DropdownMenuLabel className="font-normal">
              <p className="text-xs text-muted-foreground">{preview ? 'Your DID (sample)' : 'Your DID'}</p>
              <p className="mt-1 font-mono text-xs break-all text-foreground">{did}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={e => {
                e.preventDefault()
                void copy()
              }}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? 'Copied' : 'Copy DID'}
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/app/agents" onClick={close}>
                <BotIcon />
                Agents
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/docs/quickstart">
                <BookOpenIcon />
                Getting started
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {connectWallet && (
              <DropdownMenuItem onSelect={() => setConnecting(true)}>
                <WalletIcon />
                Connect T3N wallet
              </DropdownMenuItem>
            )}
            {backToTrial && (
              <DropdownMenuItem onSelect={backToTrial}>
                <ArrowLeftIcon />
                Back to the trial account
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={signOut}>
              <LogOutIcon />
              {preview ? 'Leave the preview' : 'Sign out'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ConnectWallet open={connecting} onOpenChange={setConnecting} />
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
