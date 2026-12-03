# setlistgen

Turn a setlist.fm setlist into a Spotify (and, if you have an app, Deezer) playlist.

Anyone can search and browse setlists without an account. Signing in with Spotify is what lets you
match tracks and create playlists. Each visitor gets their own session, so several people can use
one deployment at the same time.

## Before you deploy publicly: the Spotify user cap

A Spotify app in **Development Mode** only works for accounts you add by hand under **User
Management** in the [developer dashboard](https://developer.spotify.com/dashboard), and Spotify has
tightened this: the cap is low (historically 25, reported as 5 for client IDs created after
2026-02-11) and **the app owner needs Spotify Premium** or the app stops working entirely. Extended
Quota Mode — the way past the cap — now requires a registered business with substantial monthly
active users, so it is not realistically available for a project this size.

**Check your dashboard before promising anyone access.** In practice this means setlistgen runs as
an invite-only app: add each person's Spotify account email under User Management. The alternative
is having people self-host with their own `SPOTIFY_CLIENT_ID`.

## Setup

1. `npm install`
2. Copy `.env.local.example` to `.env.local` and fill it in:
   - `APP_URL`: the origin the app is served from. **Required in production** — it builds the OAuth
     redirect URI and the session cookie's `Secure` flag, so a wrong value is a security problem.
   - `SESSION_SECRET`: any random string of 32+ characters.
   - `SESSION_SECRET_PREVIOUS`: optional, see [Rotating the session secret](#rotating-the-session-secret).
   - `SETLISTFM_API_KEY`: from https://www.setlist.fm/settings/api
   - `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`: from the Spotify dashboard. Add the redirect URI
     `http://127.0.0.1:3000/api/auth/spotify/callback` (and your production one) and add each user's
     account under **User Management**.
   - `DEEZER_APP_ID` / `DEEZER_SECRET`: optional. Deezer stays hidden in the UI until both are set.
3. `npm run dev` and open **http://127.0.0.1:3000**. Use `127.0.0.1`, not `localhost`, so the session cookie matches the OAuth redirect.

## Scripts

| Command | |
| --- | --- |
| `npm run dev` | Dev server (Webpack) on 127.0.0.1:3000 |
| `npm run build` / `npm start` | Production build / server |
| `npm test` | Vitest unit tests |
| `npm run lint` | ESLint |

Webpack is used instead of Turbopack because Windows Application Control blocks Next's native SWC binary on this machine. Next falls back to WASM bindings, and Turbopack can't run on those.

## How it works

- `lib/setlistfm.ts`: setlist.fm client. Responses are cached with `use cache` (past setlists are
  immutable), and outgoing calls run through two rate-limited lanes that reject immediately when the
  queue is full rather than making one visitor wait behind everyone else.
- `lib/providers/`: one `MusicProvider` per service (OAuth, identity, search, create playlist, add tracks).
  Spotify uses the post-Feb-2026 endpoints (`POST /me/playlists`, `POST /playlists/{id}/items`).
- `lib/match.ts`: normalizes titles and scores candidates on title and artist. It penalizes live, karaoke and tribute versions
  unless the setlist names them. It runs a strict field search, then falls back to a keyword search.
- `lib/session.ts` / `lib/auth.ts`: the session. There is no database.

### Sign-in model

Spotify is the identity provider; Deezer is a link on an already-signed-in account.

| Action | Effect |
| --- | --- |
| Sign in with Spotify | Sets the session user and the Spotify token |
| Link Deezer | Adds a Deezer token only — requires being signed in |
| Sign out (header) | Destroys the session, Deezer link included |
| Unlink Deezer | Drops just the Deezer token |

The invariant the code relies on: a session has a user **if and only if** it has a Spotify token.
`clearToken` in `lib/session.ts` is the only place that can break it, which is why losing the
Spotify token (expiry, or a refresh Spotify definitively rejects) also signs you out.

Identity comes from `GET /v1/me` and needs **no extra scopes** — only `playlist-modify-private` and
`playlist-modify-public` are requested. Don't add `user-read-email` or `user-read-private` casually:
a refresh token never gains new scopes, so every already-connected user would get a 403 until they
went through the consent screen again.

### Session and cookies

Everything lives in one encrypted `httpOnly` cookie (`iron-session`): the user, both providers'
tokens, and any in-flight OAuth handshake. Worst case is roughly 1.5KB against the browser's 4KB
limit, and `lib/__tests__/cookie-size.test.ts` fails the build if that budget is ever blown — an
oversized cookie is dropped silently and would sign people out with no error anywhere.

Because there's no server-side session store, **signing out only clears the user's own cookie**.
There is no way to revoke a session remotely.

#### Rotating the session secret

Set `SESSION_SECRET_PREVIOUS` to the old value and `SESSION_SECRET` to the new one. iron-session
decrypts with either and re-encrypts with the new one, so nobody is signed out. Keep the old value
for 30 days (the session TTL), then remove it. Rejected cookies are logged — a burst of
`unknown-password` means a botched rotation, a burst of `invalid` can mean someone probing cookies.

### Rate limiting, honestly

`/api/match` and `/api/playlist` fan out to provider APIs, so both are rate limited per Spotify
account (20 and 10 requests per 5 minutes), and `/api/match` accepts at most 60 songs per call.

**These counters live in process memory.** They reset on every deploy, and if you run more than one
instance each enforces its own budget independently. They stop one browser tab in a loop from
exhausting the app's shared Spotify quota; they are not a guarantee. A real guarantee needs shared
state (Redis or a platform limiter), which the no-database design rules out.

The same caveat applies to the `use cache` layer: with the default handler it persists across
requests when **self-hosted**, but not on serverless, where each request may hit a different
instance. Self-host this, or switch to `use cache: remote` with a platform cache handler.

## Manual smoke checklist

The unit tests cover the pure logic; these paths need a browser.

1. Signed out: the home page and a setlist page both render, search works, header offers **Sign in with Spotify**.
2. Sign in from a setlist page → you land back on that same setlist → the header shows your name and avatar.
3. Navigate between pages → the header keeps the signed-in state without flashing back to "Sign in".
4. Create a playlist → the success callout appears → the playlist really exists in your Spotify account.
5. Link Deezer, create there too, then sign out → the Deezer link is gone as well.
6. **Two tabs**: start a Spotify login in one and a Deezer login in the other, finish both. Neither should report "Login state mismatch".
7. **Two browsers**, different Spotify accounts: each sees its own identity, and neither sees the other's playlists.
