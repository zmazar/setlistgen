import { HttpError } from "./http";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    // Log the variable name, don't return it: HttpError messages reach the client.
    console.error(`[setlistgen] Missing environment variable ${name}. Add it to .env.local (see .env.local.example).`);
    throw new HttpError(500, "The server is misconfigured.");
  }
  return value;
}

/**
 * Builds both the OAuth redirect_uri and the session cookie's `secure` flag, so a wrong
 * value is a security problem, not a cosmetic one. The loopback default is a dev
 * convenience only — in production an unset APP_URL must fail loudly rather than
 * silently register a localhost callback.
 */
export function appUrl(): string {
  const raw = process.env.APP_URL;
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      console.error("[setlistgen] APP_URL must be set in production.");
      throw new HttpError(500, "The server is misconfigured.");
    }
    return "http://127.0.0.1:3000";
  }
  return raw.replace(/\/+$/, "");
}
