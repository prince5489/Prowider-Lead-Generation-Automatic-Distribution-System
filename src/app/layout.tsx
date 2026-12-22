import type { Metadata } from "next";
import { Toaster } from "sonner";
import { QueryProvider } from "@/components/providers/query-provider";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";


export const metadata: Metadata = {
  title: "Prowider – Lead Generation & Automatic Distribution System",
  description:
    "Concurrency-safe PostgreSQL lead distribution with mandatory provider rules, round-robin rotation, HMAC-verified payment webhooks, and live dashboard polling.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <QueryProvider>
          <div className="flex min-h-screen flex-col">
            <SiteNav />
            <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
              {children}
            </main>
            <footer className="border-t border-slate-200 bg-white">
              <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
                <p>Prowider – Lead Generation &amp; Automatic Distribution System</p>
                <p>PostgreSQL · Prisma · Next.js App Router · TanStack Query</p>
              </div>
            </footer>
          </div>
          <Toaster position="top-right" richColors closeButton />
        </QueryProvider>
      </body>
    </html>
  );
}
