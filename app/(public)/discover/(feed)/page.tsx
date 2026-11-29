import { fetchDiscoverPosts } from "@/app/actions/discover";
import { DiscoverClient } from "../client";
import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { JsonLd, breadcrumbJsonLd, collectionPageJsonLd } from "@/components/seo/json-ld";
import { MakeYourOwn } from "@/components/public-shell";

const TITLE = "Commonplace: verified quotes from podcasts and interviews";
const DESCRIPTION =
  "Quote images people make with Verbatim from YouTube podcasts, interviews and lectures. Every quote is checked word for word against the video's transcript.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/discover" },
  openGraph: {
    type: "website",
    siteName: "Verbatim",
    locale: "en_IN",
    url: "/discover",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/opengraph-image"],
  },
  robots: { index: true, follow: true },
};

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string }>;
}) {
  const { category, q } = await searchParams;
  const [initialData, { data: { user } }] = await Promise.all([
    fetchDiscoverPosts(undefined, 10, category, q),
    createClient().then((supabase) => supabase.auth.getUser()),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <JsonLd
        data={[
          collectionPageJsonLd({ name: "Commonplace", description: DESCRIPTION, url: "/discover" }),
          breadcrumbJsonLd([
            { name: "Verbatim", url: "/" },
            { name: "Commonplace", url: "/discover" },
          ]),
        ]}
      />
      <div className="mb-10">
        <h1 className="heading-display text-3xl">Commonplace</h1>
        <p className="mt-2 max-w-prose text-base text-muted-foreground">
          The quote images people make with Verbatim from podcasts, interviews and lectures. Every quote here was checked
          word for word against the video&apos;s transcript.{" "}
          {user ? "Like, save and comment on the lines worth keeping." : "Sign in to like, save and comment."}
        </p>
      </div>
      {!user && <MakeYourOwn className="mb-10 max-w-2xl" />}

      <DiscoverClient
        key={`${category ?? ""}|${q ?? ""}`}
        initialPosts={initialData.posts}
        initialCursor={initialData.nextCursor}
        category={category}
        searchQuery={q}
        showFilters
      />
    </div>
  );
}
