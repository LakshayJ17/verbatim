import { AppShell } from "@/components/app-shell";
import { PublicShell } from "@/components/public-shell";
import { toShellUser } from "@/utils/auth/shell-user";
import { createClient } from "@/utils/supabase/server";

/**
 * Pages anyone can read, signed in or not: Commonplace (/discover), public
 * posts and profiles. Only public content is shown to signed-out visitors;
 * the database's read rules (RLS) decide that, not this layout. Liking,
 * commenting, saving and following still need an account.
 */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) return <AppShell user={toShellUser(user)}>{children}</AppShell>;
  return <PublicShell>{children}</PublicShell>;
}
