import { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { Providers } from "@/components/Providers";
import { NavigationProgressBar } from "@/components/NavigationProgressBar";
import { getCategories } from "@/lib/actions/products";

export const metadata: Metadata = {
  title: "Shubhdeep Marketplace | Quality Stationery & Academic Store",
  description:
    "Your trusted online marketplace by Shubhdeep Enterprises for notebooks, books, art supplies, school kits, and office essentials.",
  icons: {
    icon: "/logo.jpg",
    shortcut: "/logo.jpg",
    apple: "/logo.jpg",
  },
};

const themeInitScript = `
(function() {
  try {
    var saved = localStorage.getItem('theme');
    if (saved === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const categories = await getCategories().catch(() => []);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen flex flex-col antialiased">
        <Suspense fallback={null}>
          <NavigationProgressBar />
        </Suspense>
        <Providers>
          <AnnouncementBanner />
          <Navbar categories={categories} />
          <main className="flex-grow">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
