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
    'Your data stays private, even from the AI. Thrue-T3 runs inside a Terminal 3 enclave: account numbers, amounts and keys are hidden from the model, and payments and card spends are checked against your rules.',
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
