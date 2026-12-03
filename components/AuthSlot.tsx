import { signOut } from "@/app/actions/auth";
import { getCurrentUser } from "@/lib/auth";
import { SignInButton } from "./SignInButton";

/**
 * Reads the session, so it must stay inside a <Suspense> boundary — see app/layout.tsx.
 * Everything outside that boundary still prerenders into the static shell.
 */
export async function AuthSlot() {
  const user = await getCurrentUser();
  if (!user) return <SignInButton className="button primary small-button" />;

  return (
    <div className="user-chip">
      {/* A plain <img>: a 24px avatar isn't worth configuring images.remotePatterns for
          i.scdn.co, and a blocked or 404 image degrades to nothing. It's also well below
          the fold-level LCP the rule is warning about. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {user.avatarUrl && <img className="avatar" src={user.avatarUrl} alt="" width={24} height={24} referrerPolicy="no-referrer" />}
      <span className="small">{user.displayName}</span>
      <form action={signOut}>
        <button className="link-button" type="submit">
          Sign out
        </button>
      </form>
    </div>
  );
}
