import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { AuthBanner } from "@/components/AuthBanner";
import { AuthSlot } from "@/components/AuthSlot";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "setlistgen",
  description: "Turn setlist.fm setlists into Spotify and Deezer playlists",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={geistSans.variable}>
      <body>
        <header className="site-header">
          <div className="container header-bar">
            <Link href="/" className="brand">
              setlistgen
            </Link>
            {/* The session read must stay behind a boundary, or the whole route leaves the
                static shell. The fallback ships in that shell and is shown to signed-in
                users too, so it's a neutral skeleton rather than a "Sign in" button. */}
            <Suspense fallback={<div className="auth-skeleton" aria-label="Checking sign-in" />}>
              <AuthSlot />
            </Suspense>
          </div>
        </header>
        <main className="container">
          {/* useSearchParams() needs its own boundary under Cache Components. */}
          <Suspense fallback={null}>
            <AuthBanner />
          </Suspense>
          {children}
        </main>
      </body>
    </html>
  );
}
