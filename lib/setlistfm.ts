import { cacheLife, cacheTag } from "next/cache";
import { requireEnv } from "./env";
import { fetchJson, HttpError, sleep } from "./http";

const API = "https://api.setlist.fm/rest/1.0";

// --- Raw API types (subset) ---

export type SetlistFmSong = {
  name: string;
  info?: string;
  tape?: boolean;
  cover?: { name: string };
  with?: { name: string };
};

export type SetlistFmSetlist = {
  id: string;
  eventDate: string; // dd-MM-yyyy
  url?: string;
  artist: { mbid?: string; name: string };
  venue?: { name?: string; city?: { name?: string; state?: string; country?: { name?: string } } };
  tour?: { name: string };
  sets?: { set?: { name?: string; encore?: number; song?: SetlistFmSong[] }[] };
};

type SearchResponse = { setlist?: SetlistFmSetlist[]; total: number; page: number; itemsPerPage: number };

// --- App-facing types ---

export type Song = {
  title: string;
  /** The artist to search for: the original artist for covers, otherwise the performer. */
  artist: string;
  isCover: boolean;
  info?: string;
  setName?: string;
};

export type SetlistSummary = {
  id: string;
  artist: string;
  date: string; // yyyy-MM-dd
  venue: string;
  city: string;
  country: string;
  tour?: string;
  songCount: number;
  url?: string;
};

// setlist.fm allows ~2 requests/second per key, so calls are spaced by a minimum gap.
// Timed with performance.now(): it's monotonic, and Date.now() is an unstable value that
// would abort prerendering (nextjs.org/docs/messages/blocking-prerender-current-time) —
// which matters more now that these run inside `use cache`.
//
// Two lanes rather than one: a single chain head-of-line-blocks every visitor behind the
// slowest upstream call. The queue is bounded because an unbounded one just converts load
// into timeouts — better to say "busy" immediately than to strand request #50 for 30s.
// Per-process state, so this is a politeness budget, not a guarantee: N instances share
// one API key and each enforces its own lane. `use cache` below is what actually keeps
// the call volume down.
const MIN_GAP_MS = 600;
const LANES = 2;
const MAX_QUEUED = 12;

const lanes: Promise<unknown>[] = Array.from({ length: LANES }, () => Promise.resolve());
const laneLastCall: number[] = Array.from({ length: LANES }, () => -Infinity);
let queued = 0;

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  if (queued >= MAX_QUEUED) throw new HttpError(503, "setlist.fm is busy right now. Please try again in a moment.");
  queued++;
  // Round-robin: whichever lane is free soonest would need timing we don't track, so
  // alternate deterministically and let the per-lane gap do the spacing.
  const lane = queued % LANES;
  const run = lanes[lane].then(async () => {
    const wait = laneLastCall[lane] + MIN_GAP_MS * LANES - performance.now();
    if (wait > 0) await sleep(wait);
    laneLastCall[lane] = performance.now();
    return fn();
  });
  lanes[lane] = run.catch(() => undefined).finally(() => queued--);
  return run;
}

function call<T>(path: string): Promise<T> {
  return throttled(() =>
    fetchJson<T>(`${API}${path}`, {
      headers: { "x-api-key": requireEnv("SETLISTFM_API_KEY"), Accept: "application/json", "Accept-Language": "en" },
    }),
  );
}

/** Normalizes outside the cache so "Radiohead" and "radiohead " share one entry. */
export function searchSetlists(artistName: string, page = 1) {
  return searchSetlistsCached(artistName.trim().toLowerCase(), page);
}

async function searchSetlistsCached(artistName: string, page: number) {
  "use cache";
  const params = new URLSearchParams({ artistName, p: String(page) });
  try {
    const data = await call<SearchResponse>(`/search/setlists?${params}`);
    cacheLife("days");
    const setlists = (data.setlist ?? []).map(summarize);
    return { setlists, total: data.total, page: data.page, itemsPerPage: data.itemsPerPage };
  } catch (e) {
    // setlist.fm answers "no results" with a 404.
    if (e instanceof HttpError && e.status === 404) {
      // Don't pin an empty result for days: the artist may play a show tomorrow.
      cacheLife("minutes");
      return { setlists: [], total: 0, page, itemsPerPage: 20 };
    }
    throw e; // Thrown errors are never cached.
  }
}

export async function getSetlist(id: string) {
  "use cache";
  // A past setlist is immutable; edits on setlist.fm are rare enough to ride out.
  cacheLife("max");
  cacheTag(`setlist:${id}`);
  const raw = await call<SetlistFmSetlist>(`/setlist/${encodeURIComponent(id)}`);
  return { summary: summarize(raw), songs: flattenSongs(raw) };
}

export function flattenSongs(setlist: SetlistFmSetlist): Song[] {
  const songs: Song[] = [];
  for (const set of setlist.sets?.set ?? []) {
    const setName = set.name || (set.encore ? (set.encore > 1 ? `Encore ${set.encore}` : "Encore") : undefined);
    for (const song of set.song ?? []) {
      const title = song.name?.trim();
      // Tapes are intro/outro recordings played over the PA, not performed songs.
      if (!title || song.tape) continue;
      songs.push({
        title,
        artist: song.cover?.name ?? setlist.artist.name,
        isCover: Boolean(song.cover),
        info: song.info,
        setName,
      });
    }
  }
  return songs;
}

/** dd-MM-yyyy -> yyyy-MM-dd */
export function isoDate(eventDate: string): string {
  const [d, m, y] = eventDate.split("-");
  return y && m && d ? `${y}-${m}-${d}` : eventDate;
}

function summarize(s: SetlistFmSetlist): SetlistSummary {
  return {
    id: s.id,
    artist: s.artist.name,
    date: isoDate(s.eventDate),
    venue: s.venue?.name ?? "",
    city: s.venue?.city?.name ?? "",
    country: s.venue?.city?.country?.name ?? "",
    tour: s.tour?.name,
    songCount: flattenSongs(s).length,
    url: s.url,
  };
}
