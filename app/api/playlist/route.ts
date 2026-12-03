import { errorResponse, HttpError } from "@/lib/http";
import { getProvider } from "@/lib/providers";
import { consume } from "@/lib/ratelimit";
import { getAccessToken, getSession } from "@/lib/session";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const provider = getProvider(body.provider);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const description = typeof body.description === "string" ? body.description : "";
    const trackIds: unknown = body.trackIds;
    if (!name) throw new HttpError(400, "Playlist name is required");
    if (!Array.isArray(trackIds) || trackIds.length === 0 || !trackIds.every((t) => typeof t === "string" && t)) {
      throw new HttpError(400, "trackIds must be a non-empty array of strings");
    }

    const session = await getSession();
    const token = await getAccessToken(session, provider.id);
    consume(`playlist:${session.user?.accountId ?? "anonymous"}`, 10, 5 * 60_000);
    const playlist = await provider.createPlaylist(name, description, token);
    await provider.addTracks(playlist.id, trackIds as string[], token);
    return Response.json({ ...playlist, added: trackIds.length });
  } catch (e) {
    return errorResponse(e);
  }
}
