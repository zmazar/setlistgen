export type ProviderId = "spotify" | "deezer";

export const PROVIDER_IDS: ProviderId[] = ["spotify", "deezer"];

/** The provider that establishes who the user is. Others are secondary links on that account. */
export const IDENTITY_PROVIDER = "spotify" as const satisfies ProviderId;

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDER_IDS as string[]).includes(value);
}

/** Display names live here so Client Components can read one without importing server code. */
export const PROVIDER_NAMES: Record<ProviderId, string> = { spotify: "Spotify", deezer: "Deezer" };

export function providerName(id: unknown): string {
  return isProviderId(id) ? PROVIDER_NAMES[id] : "the service";
}

export type StoredToken = {
  accessToken: string;
  refreshToken?: string;
  /** Epoch ms; undefined means the token does not expire. */
  expiresAt?: number;
};

export type SongQuery = { artist: string; title: string };

export type ProviderIdentity = {
  /** Stable, provider-scoped account key. Safe to use as a rate-limit key. */
  accountId: string;
  displayName?: string;
  avatarUrl?: string;
};

export type TrackCandidate = {
  /** The identifier the provider needs to add the track to a playlist (Spotify URI, Deezer track id). */
  id: string;
  title: string;
  artists: string[];
  album?: string;
  url?: string;
};

export type TrackMatch = TrackCandidate & { score: number };

export interface MusicProvider {
  id: ProviderId;
  name: string;
  isConfigured(): boolean;
  authorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<StoredToken>;
  refresh?(token: StoredToken): Promise<StoredToken>;
  /** Fetch the signed-in account. Only the identity provider is required to implement this. */
  getIdentity?(accessToken: string): Promise<ProviderIdentity>;
  /** `strict` uses field filters (artist:/track:); loose is a plain keyword search. */
  search(song: SongQuery, strict: boolean, accessToken: string): Promise<TrackCandidate[]>;
  createPlaylist(name: string, description: string, accessToken: string): Promise<{ id: string; url: string }>;
  addTracks(playlistId: string, trackIds: string[], accessToken: string): Promise<void>;
}
