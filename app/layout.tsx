import { Analytics } from '@vercel/analytics/next'
import { Geist, Geist_Mono } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import './globals.css'

const geistSans = Geist({ subsets: ['latin'], variable: '--font-geist-sans' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

export const metadata: Metadata = {
  title: 'eXpServer Explorer — Interactive internals for eXpServer',
  description:
    'Explore all four phases of eXpServer — TCP foundations, the epoll core, HTTP responses and config-driven routing, IP access lists, gzip, and load balancing — through interactive isometric diagrams, sequence views, 3D scenes, live tick simulations, and a live xps_config.json lab.',
}

export const viewport: Viewport = {
  colorScheme: 'dark light',
  themeColor: '#060d1e',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" data-theme="dark">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
