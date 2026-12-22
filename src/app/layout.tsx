import type { Metadata, Viewport } from "next";
import { Poppins, Roboto } from "next/font/google";
import { LogoIntro } from "@/components/loader/logo-intro";
import { Providers } from "@/components/providers";
import "./globals.css";

// Body text. latin-ext carries the rupee sign.
const roboto = Roboto({ variable: "--font-roboto", subsets: ["latin", "latin-ext"], display: "swap" });
// Headings and key figures.
const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Dinezoq", template: "%s · Dinezoq" },
  description: "QR ordering, kitchen display, POS and restaurant operations in one system.",
  applicationName: "Dinezoq",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f4" },
    { media: "(prefers-color-scheme: dark)", color: "#161614" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${roboto.variable} ${poppins.variable} h-full antialiased`}>
      <body className="min-h-full">
        <LogoIntro />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
