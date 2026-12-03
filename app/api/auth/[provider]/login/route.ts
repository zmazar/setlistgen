import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { errorResponse } from "@/lib/http";
import { startHandshake, withParam } from "@/lib/oauth";
import { getProvider, providers } from "@/lib/providers";
import { IDENTITY_PROVIDER } from "@/lib/providers/types";
import { getSession, safeReturnTo } from "@/lib/session";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/auth/[provider]/login">) {
  let url: string;
  try {
    const provider = getProvider((await ctx.params).provider);
    const session = await getSession();
    const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));

    // Secondary providers are links on a signed-in account, not a way in: a Deezer-only
    // session would have tokens but no identity, so the header would read "signed out"
    // while /api/match still worked. Skipped when Spotify isn't configured at all, so
    // single-provider dev setups keep working.
    if (provider.id !== IDENTITY_PROVIDER && providers[IDENTITY_PROVIDER].isConfigured() && !session.user) {
      redirect(withParam(returnTo, "authError", `Sign in with Spotify before linking ${provider.name}.`));
    }

    const state = crypto.randomUUID();
    session.oauth = startHandshake(session.oauth, provider.id, state, returnTo, Date.now());
    await session.save();
    url = provider.authorizeUrl(state);
  } catch (e) {
    return errorResponse(e);
  }
  // Outside the try: redirect() throws NEXT_REDIRECT, which errorResponse must not swallow.
  redirect(url);
}
