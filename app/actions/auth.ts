"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";

/**
 * Signs out of everything, secondary links included: Deezer is a link on a Spotify-backed
 * account, so it shouldn't outlive the account.
 *
 * A Server Action rather than a fetch POST on purpose — it works without JS, and the
 * redirect clears the client router cache, which is what stops the private-cached header
 * from rendering a stale signed-in state.
 */
export async function signOut() {
  const session = await getSession();
  session.destroy();
  redirect("/");
}
