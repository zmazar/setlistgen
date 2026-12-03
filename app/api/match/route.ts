import { errorResponse, HttpError, mapLimit } from "@/lib/http";
import { findMatch } from "@/lib/match";
import { getProvider } from "@/lib/providers";
import type { SongQuery, TrackMatch } from "@/lib/providers/types";
import { consume } from "@/lib/ratelimit";
import { getAccessToken, getSession } from "@/lib/session";

export type MatchResult = { match: TrackMatch | null; error?: string };

// Each song costs up to 2 provider searches, so this bounds the fan-out of one request.
// The longest real setlists run ~40 songs.
const MAX_SONGS = 60;

function parseSongs(value: unknown): SongQuery[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_SONGS) {
    throw new HttpError(400, `songs must be an array of 1-${MAX_SONGS} items`);
  }
  return value.map((s) => {
    const artist = typeof s?.artist === "string" ? s.artist.trim() : "";
    const title = typeof s?.title === "string" ? s.title.trim() : "";
    if (!artist || !title) throw new HttpError(400, "Each song needs an artist and a title");
    return { artist, title };
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const provider = getProvider(body.provider);
    const songs = parseSongs(body.songs);
    const session = await getSession();
    const token = await getAccessToken(session, provider.id);
    // Keyed on the Spotify account, not the cookie: clearing cookies and signing back in
    // yields the same account id, so the limit can't be shaken off.
    consume(`match:${session.user?.accountId ?? "anonymous"}`, 20, 5 * 60_000);

    const results = await mapLimit(songs, 3, async (song): Promise<MatchResult> => {
      try {
        return { match: await findMatch(provider, song, token) };
      } catch (e) {
        // Auth and rate-limit failures affect every song; fail the whole request.
        if (e instanceof HttpError && (e.status === 401 || e.status === 403 || e.status === 429)) throw e;
        return { match: null, error: e instanceof Error ? e.message : String(e) };
      }
    });
    return Response.json({ results });
  } catch (e) {
    return errorResponse(e);
  }
}
