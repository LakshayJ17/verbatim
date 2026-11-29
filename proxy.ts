import { type NextRequest } from "next/server";
import { updateSession } from "@/utils/supabase/middleware";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Every path except Next's static files and the public metadata routes,
     * which need no session. Listed by name rather than by file extension, so
     * a page path such as /library/x.png still gets the sign-in check.
     */
    "/((?!_next/static|_next/image|favicon.ico|opengraph-image|twitter-image|robots.txt|sitemap.xml|llms.txt).*)",
  ],
};
