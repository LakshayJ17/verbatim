import { absoluteUrl } from "@/components/seo/json-ld";
import { FAQS, FEATURES, SITE_NAME, SITE_SUMMARY } from "@/components/seo/site-facts";

// The same at every request: built once, at build time.
export const dynamic = "force-static";

/**
 * /llms.txt: a plain summary of Verbatim for AI assistants and the tools
 * that read sites for them (https://llmstxt.org). Built from the same facts
 * as the landing page's questions and structured data.
 */
export function GET() {
  const body = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_SUMMARY}`,
    "",
    "Paste a link to a YouTube podcast, interview or lecture. Verbatim reads the transcript, picks the best quotes and key ideas, checks every quote against the transcript, and lays each one out as a quote image with the speaker's name and the video's title. Only quotes that match the transcript exactly can be posted publicly.",
    "",
    "## Features",
    "",
    ...FEATURES.map((f) => `- ${f}`),
    "",
    "## Pages",
    "",
    `- [Home](${absoluteUrl("/")}): what Verbatim does, how it works, and common questions`,
    `- [Commonplace](${absoluteUrl("/discover")}): the public feed of verified quote images`,
    `- [Create a free account](${absoluteUrl("/signup")})`,
    `- [Terms of service](${absoluteUrl("/terms")})`,
    `- [Cookie policy](${absoluteUrl("/cookies")})`,
    "",
    "## Questions",
    "",
    ...FAQS.flatMap((f) => [`### ${f.question}`, "", f.answer, ""]),
  ].join("\n");

  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
