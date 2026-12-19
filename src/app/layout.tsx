import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegistrar } from "@/components/PwaRegistrar";

export const metadata: Metadata = {
  title: "AIODiary - Psikolojik Günlük ve Takip Uygulaması",
  description:
    "Tedavi sürecindeki danışanların psikolojik durumlarını günlük takibi ile analiz eden PWA uygulaması.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "AIODiary",
  },
};

export const viewport: Viewport = {
  themeColor: "#3A7D6B",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body className="min-h-screen bg-[#F9F8F4] text-[#222222]">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
