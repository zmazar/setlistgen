import { redirect, unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { consumeHandshake, validateCallback, withParam } from "@/lib/oauth";
import { getProvider } from "@/lib/providers";
import { IDENTITY_PROVIDER } from "@/lib/providers/types";
import { getSession, safeReturnTo } from "@/lib/session";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/auth/[provider]/callback">) {
  const { provider: providerId } = await ctx.params;
  const params = request.nextUrl.searchParams;
  const now = Date.now();
  const session = await getSession();

  // Consume the slot before anything can throw, so an unknown provider id can't leave
  // a stale (and still replayable) handshake behind.
  const { pending, rest } = consumeHandshake(session.oauth, providerId, now);
  session.oauth = rest;
  const returnTo = safeReturnTo(pending?.returnTo);
  let destination: string;

  try {
    const provider = getProvider(providerId);
    const check = validateCallback(
      pending,
      { state: params.get("state"), error: params.get("error") ?? params.get("error_reason") },
      provider.name,
      now,
    );
    if (!check.ok) throw new Error(check.reason);

    const code = params.get("code");
    if (!code) throw new Error(`${provider.name} did not return an authorization code`);

    const token = await provider.exchangeCode(code);
    if (provider.id === IDENTITY_PROVIDER) {
      // Fail the whole sign-in if identity can't be read: a token with no user breaks the
      // user <=> token invariant and leaves the header half-signed-in.
      if (!provider.getIdentity) throw new Error(`${provider.name} cannot provide an account identity`);
      const identity = await provider.getIdentity(token.accessToken);
      session.user = { ...identity, signedInAt: now };
    }
    session.tokens = { ...session.tokens, [provider.id]: token };
    await session.save();
    destination = withParam(returnTo, "connected", provider.id);
  } catch (e) {
    unstable_rethrow(e);
    // Still save: the consumed handshake must not survive a failed attempt.
    await session.save();
    destination = withParam(returnTo, "authError", e instanceof Error ? e.message : String(e));
  }
  redirect(destination);
}
