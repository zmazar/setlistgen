import { errorResponse } from "@/lib/http";
import { providers } from "@/lib/providers";
import { IDENTITY_PROVIDER, type ProviderId } from "@/lib/providers/types";
import { getSession } from "@/lib/session";

export type ProviderStatus = {
  id: ProviderId;
  name: string;
  configured: boolean;
  connected: boolean;
  /** True for the provider that signs the user in; the rest are links on that account. */
  isIdentity: boolean;
};

export type AuthStatus = {
  user: { displayName: string; avatarUrl?: string } | null;
  providers: ProviderStatus[];
};

export async function GET() {
  try {
    const session = await getSession();
    const body: AuthStatus = {
      user: session.user ? { displayName: session.user.displayName || "Spotify user", avatarUrl: session.user.avatarUrl } : null,
      providers: Object.values(providers).map((p) => ({
        id: p.id,
        name: p.name,
        configured: p.isConfigured(),
        connected: p.isConfigured() && Boolean(session.tokens?.[p.id]),
        isIdentity: p.id === IDENTITY_PROVIDER,
      })),
    };
    return Response.json(body);
  } catch (e) {
    return errorResponse(e);
  }
}
