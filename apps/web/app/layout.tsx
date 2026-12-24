import '@fontsource-variable/host-grotesk'
import '@fontsource/fragment-mono'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { ThemeProvider } from '@/components/theme'
import { Toaster } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'Thrue-T3', template: '%s · Thrue-T3' },
  description:
    'AI for finance work inside a Terminal 3 enclave: accounts, amounts and keys are hidden from the model, payments and card spends are checked against your rules, and code is scanned for leaks.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-svh">
        <ThemeProvider>
          <TooltipProvider>
            {children}
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
