import ThemeProvider from "@rahoot/web/components/ThemeProvider"
import Toaster from "@rahoot/web/components/Toaster"
import { SocketProvider } from "@rahoot/web/contexts/socketProvider"
import type { Metadata, Viewport } from "next"
import { Montserrat } from "next/font/google"
import { PropsWithChildren } from "react"
import "./globals.css"

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: "Rahoot",
  icons: "/icon.svg",
}

export const viewport: Viewport = {
  themeColor: "#005f8a",
}

const RootLayout = ({ children }: PropsWithChildren) => (
  <html lang="en" className={montserrat.variable} suppressHydrationWarning={true}>
    <body className="bg-secondary font-sans antialiased">
      <SocketProvider>
        <ThemeProvider />
        <main className="text-base-[8px] flex flex-col">{children}</main>
        <Toaster />
      </SocketProvider>
    </body>
  </html>
)

export default RootLayout
