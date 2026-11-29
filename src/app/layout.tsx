import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Noto_Sans_Arabic, Noto_Sans_Bengali } from "next/font/google";
import "./globals.css";
import { GlobalProviders } from "@/components/GlobalProviders";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const notoSansArabic = Noto_Sans_Arabic({
  subsets: ["arabic"],
  variable: "--font-arabic",
  display: "swap",
});

const notoSansBengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  variable: "--font-bengali",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Afzal Healthcare — MediRoute India",
  description:
    "Clinical coordination and care portal by Afzal Healthcare for international patients receiving treatment at accredited Indian hospitals.",
  keywords: [
    "Afzal Healthcare",
    "MediRoute India",
    "medical travel",
    "India",
    "healthcare",
    "hospital",
    "doctor",
    "patient coordination",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${plusJakartaSans.variable} ${notoSansArabic.variable} ${notoSansBengali.variable}`}
    >
      <body className="font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:z-[9999] focus:top-2 focus:start-2 focus:px-4 focus:py-2.5 focus:min-h-[44px] focus:inline-flex focus:items-center focus:bg-primary-600 focus:text-white focus:rounded-md focus:text-sm focus:font-semibold focus:shadow-md"
        >
          Skip to main content
        </a>
        <GlobalProviders>{children}</GlobalProviders>
      </body>
    </html>
  );
}
