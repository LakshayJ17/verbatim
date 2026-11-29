/**
 * JSON-LD structured data (server components, no client JS): what search
 * engines and AI tools read to understand what a page is about.
 *
 *   <JsonLd data={siteJsonLd()} />                  landing page
 *   <JsonLd data={[collectionPageJsonLd(...), breadcrumbJsonLd(...)]} />
 *
 * `JsonLd` serialises with every `<` written as a unicode escape (per the Next.js JSON-LD
 * guide), so user-written text can't close the script tag.
 *
 * Only facts the product really has: no ratings or reviews (fabricated values
 * break Google's structured data policies). The price is 0 because Verbatim is
 * free to use. Facts and wording come from site-facts.ts.
 *
 * The absolute base URL comes from NEXT_PUBLIC_SITE_URL (fallback
 * http://localhost:3000).
 */
import { FAQS, FEATURES, SITE_DESCRIPTION, SITE_NAME, SITE_SUMMARY, type Faq } from "./site-facts";

type JsonLdObject = Record<string, unknown>;

/** Absolute site origin without a trailing slash. */
export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  try {
    return new URL(raw).origin;
  } catch {
    return "http://localhost:3000";
  }
}

/** Resolves a relative path (or absolute URL) against the site origin. */
export function absoluteUrl(pathOrUrl: string): string {
  return new URL(pathOrUrl, `${getSiteUrl()}/`).toString();
}

/** Stable ids, so pages can point at the same organisation and site. */
const ids = {
  organization: () => absoluteUrl("/#organization"),
  website: () => absoluteUrl("/#website"),
  app: () => absoluteUrl("/#app"),
};

export function organizationJsonLd(): JsonLdObject {
  return {
    "@type": "Organization",
    "@id": ids.organization(),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: SITE_SUMMARY,
  };
}

export function websiteJsonLd(): JsonLdObject {
  return {
    "@type": "WebSite",
    "@id": ids.website(),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
    publisher: { "@id": ids.organization() },
  };
}

export function webApplicationJsonLd(): JsonLdObject {
  return {
    "@type": "WebApplication",
    "@id": ids.app(),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: SITE_SUMMARY,
    applicationCategory: "DesignApplication",
    operatingSystem: "Web",
    browserRequirements: "Requires JavaScript",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    featureList: FEATURES,
    publisher: { "@id": ids.organization() },
  };
}

export function faqPageJsonLd(faqs: Faq[] = FAQS): JsonLdObject {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}

/** Everything the landing page describes, as one linked graph. */
export function siteJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@graph": [organizationJsonLd(), websiteJsonLd(), webApplicationJsonLd(), { ...faqPageJsonLd(), "@id": absoluteUrl("/#faq") }],
  };
}

export type BreadcrumbItem = { name: string; url: string };

export function breadcrumbJsonLd(items: BreadcrumbItem[]): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.url),
    })),
  };
}

/** Commonplace: the public feed. */
export function collectionPageJsonLd({ name, description, url }: { name: string; description: string; url: string }): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url: absoluteUrl(url),
    isPartOf: { "@id": ids.website() },
  };
}

/** A published quote or idea. Only fields the post really has are included. */
export function postJsonLd({
  url,
  kind,
  text,
  speaker,
  verified,
  imageUrl,
  published,
  author,
  source,
}: {
  url: string;
  kind: "quote" | "insight";
  text: string;
  speaker?: string | null;
  verified?: boolean;
  imageUrl?: string | null;
  published?: string | null;
  author?: { name: string; url: string } | null;
  source?: { title?: string | null; channel?: string | null; url?: string | null } | null;
}): JsonLdObject {
  const video =
    source?.url || source?.title
      ? {
          "@type": "VideoObject",
          ...(source.title ? { name: source.title } : {}),
          ...(source.url ? { url: source.url } : {}),
          ...(source.channel ? { author: { "@type": "Person", name: source.channel } } : {}),
        }
      : undefined;
  return {
    "@context": "https://schema.org",
    "@type": kind === "quote" ? "Quotation" : "CreativeWork",
    url: absoluteUrl(url),
    text,
    ...(kind === "quote" && speaker ? { spokenByCharacter: { "@type": "Person", name: speaker } } : {}),
    ...(kind === "quote" && verified ? { description: "Checked word for word against the video's transcript." } : {}),
    ...(imageUrl ? { image: imageUrl } : {}),
    ...(published ? { datePublished: published } : {}),
    ...(author ? { creator: { "@type": "Person", name: author.name, url: absoluteUrl(author.url) } } : {}),
    ...(video ? { isBasedOn: video } : {}),
    isPartOf: { "@id": ids.website() },
  };
}

/** A person's public page on Verbatim. */
export function profilePageJsonLd({
  url,
  name,
  username,
  bio,
  image,
}: {
  url: string;
  name: string;
  username?: string | null;
  bio?: string | null;
  image?: string | null;
}): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: absoluteUrl(url),
    mainEntity: {
      "@type": "Person",
      name,
      ...(username ? { alternateName: `@${username}` } : {}),
      ...(bio ? { description: bio } : {}),
      ...(image ? { image } : {}),
      url: absoluteUrl(url),
    },
    isPartOf: { "@id": ids.website() },
  };
}

/** Serialises JSON for embedding in a script tag, escaping `<`. */
export function serializeJsonLd(data: JsonLdObject | JsonLdObject[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function JsonLd({ data }: { data: JsonLdObject | JsonLdObject[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
