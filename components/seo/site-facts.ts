/**
 * What Verbatim is, in plain facts: one source for the landing page's
 * questions, the structured data search engines read (json-ld.tsx) and the
 * summary for AI tools (/llms.txt). Keep every answer true to the product;
 * the numbers come from the code where they can.
 */
import { DESIGN_STYLES } from "@/utils/design/styles";
import { FORMAT_PRESETS } from "@/utils/design/presets";

export const SITE_NAME = "Verbatim";

/** One sentence: what it is and why it is different. */
export const SITE_SUMMARY =
  "Verbatim is a free web app that turns YouTube podcasts, interviews and lectures into quote images, and checks every quote word for word against the video's transcript.";

/** For meta descriptions: under about 160 characters. */
export const SITE_DESCRIPTION =
  "Turn YouTube podcasts, interviews and lectures into quote images. Verbatim finds the best lines and checks each one word for word against the transcript. Free.";

/** Matches MAX_CONTENT_DURATION_SECONDS' default (app/actions/preflight.ts). */
export const MAX_VIDEO_HOURS = 2;
/** Matches the source_create rate limit (utils/rate-limit.ts). */
export const VIDEOS_PER_DAY = 5;

const styleNames = Object.values(DESIGN_STYLES).map((s) => s.label);
const sizeList = Object.values(FORMAT_PRESETS).map((f) => `${f.label} (${f.width} x ${f.height})`);

function listOf(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export const FEATURES = [
  "Finds the best quotes and key ideas in a YouTube video",
  "Checks every quote word for word against the video's transcript",
  "Keeps the speaker's name and the video's title on every image",
  `${styleNames.length} designs and ${sizeList.length} sizes for posts, stories and profile banners`,
  "Full-resolution PNG downloads",
  "Commonplace, a public feed of verified quote images",
];

export interface Faq {
  question: string;
  answer: string;
}

export const FAQS: Faq[] = [
  {
    question: "What is Verbatim?",
    answer: `${SITE_SUMMARY} Paste a link and it finds the lines worth sharing, then lays each one out in ready-to-share designs with the speaker's name and the video's title.`,
  },
  {
    question: "How does Verbatim make sure a quote is real?",
    answer:
      "Every quote is matched against the video's transcript. An exact match is marked verified. A close match, where 80% or more of the words line up, is marked needs review so you can check it against the video. A quote that isn't in the transcript is rejected. Only verified quotes can be posted publicly.",
  },
  {
    question: "Which videos can I use?",
    answer: `Public YouTube videos up to ${MAX_VIDEO_HOURS} hours long, such as podcasts, interviews, talks and lectures. Videos with a transcript give the best results. Without one, quotes can't be checked, so they can be downloaded but not posted publicly.`,
  },
  {
    question: "Is Verbatim free?",
    answer: `Yes. Verbatim is free to use. Each account can add up to ${VIDEOS_PER_DAY} new videos a day.`,
  },
  {
    question: "What designs and sizes are there?",
    answer: `${styleNames.length} designs (${listOf(styleNames)}) in ${sizeList.length} sizes: ${listOf(sizeList)}. Images download as full-resolution PNG files.`,
  },
  {
    question: "Do I need an account?",
    answer:
      "You can try Verbatim as a guest. To save designs and post to Commonplace you need a free account, made with Google or an email address.",
  },
  {
    question: "What is Commonplace?",
    answer:
      "Commonplace is Verbatim's public feed of quote images. Anyone can read it. With an account you can post your own and like, comment on and save other people's.",
  },
  {
    question: "Which languages does Verbatim support?",
    answer:
      "Quotes are kept in the language they were spoken in, never translated. Posted images support Latin, Greek, Cyrillic and Devanagari scripts, which covers English, Hindi and many other languages. Quotes in other scripts can still be downloaded.",
  },
];
