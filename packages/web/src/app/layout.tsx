import AnimationProvider from "@rahoot/web/components/AnimationProvider"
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
  icons: {
    icon: [
      { url: "/brand/wing-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/wing-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/brand/apple-touch-icon.png",
  },
}

export const viewport: Viewport = {
  themeColor: "#005f8a",
}

const RootLayout = ({ children }: PropsWithChildren) => (
  <html lang="en" className={montserrat.variable} suppressHydrationWarning={true}>
    <body className="bg-secondary font-sans antialiased">
      <SocketProvider>
        <AnimationProvider>
          <ThemeProvider />
          <main className="flex flex-col">{children}</main>
          <Toaster />
        </AnimationProvider>
      </SocketProvider>
    </body>
  </html>
)

export default RootLayout
