import { AppShell } from "@/components/app-shell";
import { toShellUser } from "@/utils/auth/shell-user";
import { createClient } from "@/utils/supabase/server";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

// Signed-in app pages are private. The pages anyone can read (Commonplace,
// posts, profiles) live in app/(public) instead.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return <AppShell user={toShellUser(user)}>{children}</AppShell>;
}
