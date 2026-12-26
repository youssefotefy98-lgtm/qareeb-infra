import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSplit, place, siteOf } from "@/lib/hosts";

/** Staff addresses never show up in search */
function staff(host: string | null, response: NextResponse) {
  if (isSplit() && siteOf(host) !== "customer") response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

// Sends each page to its own address (lib/hosts), keeps the Supabase session fresh and sends signed-out visitors to /login.
export async function middleware(request: NextRequest) {
  const host = request.headers.get("host");
  const move = place(host, request.nextUrl.pathname, request.nextUrl.search);
  if (move === "missing") return new NextResponse(null, { status: 404 });
  // temporary on purpose: browsers remember a permanent redirect, and the domain will change with the company name
  if (move) return NextResponse.redirect(move.to, 307);
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const path = request.nextUrl.pathname;
  // each installed app (nurse, admin) keeps its sign-in inside its own address, so the app never opens a browser bar
  const app = path.startsWith("/nurse") ? "nurse" : path.startsWith("/admin") ? "admin" : null;
  if (app && path === `/${app}/login`) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const headers = new Headers(request.headers);
    headers.set("x-qareeb-app", app);
    return staff(host, NextResponse.rewrite(url, { request: { headers } }));
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && app) {
    const url = request.nextUrl.clone();
    url.pathname = `/${app}/login`;
    url.search = "";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return staff(host, response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/push|api/version|sw.js|favicon.ico|icon.svg|logo-mark.svg|.*\\.(?:png|jpg|svg|webp|webmanifest)$).*)"],
};
