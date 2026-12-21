'use client'
import { MoonIcon, SunIcon } from 'lucide-react'
import { ThemeProvider as Provider, useTheme } from 'next-themes'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export const ThemeProvider = ({ children }: { children: ReactNode }) => (
  <Provider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
    {children}
  </Provider>
)

/** The icons swap through CSS, so there is no hydration mismatch. */
export function ThemeToggle({ label = 'Toggle theme', className }: { label?: string; className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={className}
      aria-label={label}
      title={label}
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
    >
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  )
}
