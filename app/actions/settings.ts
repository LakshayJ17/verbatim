"use server";

import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { removeUserGraphics } from "@/utils/design/storage-cleanup";
import { redirect } from "next/navigation";

/**
 * Self-service account deletion:
 *  1. delete the user's images in public_graphics/posts/{uid}/ with the
 *     service role, for the id of the signed-in user (users can't delete
 *     from the bucket themselves since the 20261129100000 migration),
 *  2. call the delete_my_account() database function with the user's own
 *     session, which deletes
 *     auth.users WHERE id = auth.uid(); the FK cascade removes the profile and
 *     everything that belongs to it,
 *  3. sign out and go to the home page.
 */
export async function deleteAccount() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || user.is_anonymous) return { error: "Unauthorized" };

  try {
    const storageError = await removeUserGraphics(createAdminClient(), user.id);
    if (storageError) {
      console.error("Storage cleanup failed:", storageError);
      return { error: "Failed to delete your images. Your account was not deleted. Try again." };
    }

    const { error: deleteError } = await supabase.rpc("delete_my_account");
    if (deleteError) {
      console.error("Account deletion failed:", deleteError.message);
      return { error: "Failed to delete your account. Try again." };
    }

    // The auth user is gone; this clears the session cookies.
    await supabase.auth.signOut();
  } catch (error: unknown) {
    console.error("Account deletion error:", error);
    return { error: "Something went wrong while deleting your account. Try again." };
  }

  redirect("/");
}
