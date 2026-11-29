import type { User } from "@supabase/supabase-js";
import type { ShellUser } from "@/components/app-shell";
import { isAdminUser } from "./roles";

/**
 * Only what the app shell shows. Layouts pass this instead of the whole auth
 * user, which would put identities, metadata and sign-in times into every
 * page's payload.
 */
export function toShellUser(user: User): ShellUser {
  const fullName = user.user_metadata?.full_name;
  return {
    id: user.id,
    email: user.email ?? null,
    fullName: typeof fullName === "string" && fullName ? fullName : null,
    isAdmin: isAdminUser(user),
  };
}
