import Link from "next/link";
import { Footer } from "@/components/footer";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The frame for pages anyone can read (Commonplace, posts, profiles) when
 * nobody is signed in: the name, the feed, and the way in. Signed-in people
 * see the usual app shell on the same pages instead.
 */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 bg-sidebar">
        <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="heading-display text-2xl text-foreground">Verbatim</span>
          </Link>
          <div className="flex items-center gap-1 sm:gap-2">
            <Link href="/discover" className="hidden h-10 items-center whitespace-nowrap rounded-md px-3 text-base text-foreground hover:bg-sidebar-accent sm:flex">
              Commonplace
            </Link>
            <Link href="/login" className="flex h-10 items-center whitespace-nowrap rounded-md px-2 text-base text-foreground hover:bg-sidebar-accent sm:px-3">
              Sign in
            </Link>
            <Link href="/signup" className={cn(buttonVariants(), "h-10 whitespace-nowrap px-3 text-base sm:px-4")}>
              Create account
            </Link>
          </div>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <Footer />
    </div>
  );
}

/** A short invitation shown to signed-out readers under public content. */
export function MakeYourOwn({ className }: { className?: string }) {
  return (
    <aside aria-label="Make your own" className={cn("rounded-xl border border-border bg-card p-5", className)}>
      <p className="text-base font-medium text-foreground">Make quote images from any YouTube video</p>
      <p className="mt-1 text-base text-muted-foreground">
        Paste a link to a podcast, interview or lecture. Verbatim finds the best quotes and checks each one word for word
        against the transcript. Free to use.
      </p>
      <Link href="/signup" className={cn(buttonVariants(), "mt-4 h-10 px-4 text-base")}>
        Create a free account
      </Link>
    </aside>
  );
}
