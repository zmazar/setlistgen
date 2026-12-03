"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { IDENTITY_PROVIDER } from "@/lib/providers/types";

/** Client-side only for `returnTo`: the sign-in should come back to the page you left. */
export function SignInButton({ className = "button primary", children }: { className?: string; children?: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Keep the query string — dropping it would lose a search or page param across the round trip.
  const query = searchParams.toString();
  const returnTo = query ? `${pathname}?${query}` : pathname;
  return (
    <a className={className} href={`/api/auth/${IDENTITY_PROVIDER}/login?${new URLSearchParams({ returnTo })}`}>
      {children ?? "Sign in with Spotify"}
    </a>
  );
}
