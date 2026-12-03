"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { providerName } from "@/lib/providers/types";

/**
 * Surfaces the result of an OAuth round-trip. Lives in the layout rather than in
 * PlaylistBuilder so a sign-in started from the header reports back wherever the user lands.
 *
 * Derived straight from the URL rather than mirrored into state, which keeps the outcome
 * readable on reload and avoids a setState-in-effect cascade. Dismissing is what strips the
 * params, so the banner and the URL can never disagree.
 */
export function AuthBanner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const authError = searchParams.get("authError");
  const connected = searchParams.get("connected");
  if (!authError && !connected) return null;

  function dismiss() {
    const rest = new URLSearchParams(searchParams);
    rest.delete("authError");
    rest.delete("connected");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <div className={`banner ${authError ? "error" : ""}`} role="status" aria-live="polite">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className={authError ? undefined : "ok"}>{authError ?? `Connected to ${providerName(connected)}.`}</span>
        <button className="link-button" onClick={dismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
