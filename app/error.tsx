"use client";

import Link from "next/link";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="banner error">
      <p style={{ marginTop: 0 }}>Something went wrong.</p>
      {/* In production React replaces the message with a digest, so show that instead:
          it's the only thing that ties this page to a server log line. */}
      {error.digest && <p className="muted small">Reference: {error.digest}</p>}
      <div className="row">
        <button onClick={() => retry()}>Try again</button>
        <Link href="/" className="button">
          Back to search
        </Link>
      </div>
    </div>
  );
}
