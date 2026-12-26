import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSplit, place, siteOf } from "@/lib/hosts";
import { LANG_COOKIE, asLang, hasEnglishAddress, langHref, withoutLang } from "@/lib/i18n";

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

  // the language: /en/... on public pages, the remembered choice everywhere else
  const asked = request.nextUrl.pathname;
  const path = withoutLang(asked);
  const english = path !== asked;
  const lang = english ? "en" : asLang(request.cookies.get(LANG_COOKIE)?.value);
  const remember = (r: NextResponse) => {
    // only when a page is opened, not when the browser loads links ahead: that could undo a switch back to Arabic
    if (english && request.headers.get("sec-fetch-dest") !== "empty") r.cookies.set(LANG_COOKIE, "en", { path: "/", maxAge: 31536000, sameSite: "lax", secure: request.nextUrl.protocol === "https:" });
    return r;
  };
  const go = english ? (hasEnglishAddress(path) ? null : path) : langHref(asked, lang) === asked ? null : langHref(asked, lang);
  if (go) {
    const url = request.nextUrl.clone();
    url.pathname = go;
    return remember(NextResponse.redirect(url, 307));
  }
  const carry = (extra: Record<string, string> = {}, pathname = path) => {
    const headers = new Headers(request.headers);
    headers.set("x-lang", lang);
    headers.delete("x-qareeb-app");
    Object.entries(extra).forEach(([k, v]) => headers.set(k, v));
    if (pathname === asked) return remember(NextResponse.next({ request: { headers } }));
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    return remember(NextResponse.rewrite(url, { request: { headers } }));
  };
  let response = carry();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = carry();
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  // each installed app (nurse, admin) keeps its sign-in inside its own address, so the app never opens a browser bar
  const app = path.startsWith("/nurse") ? "nurse" : path.startsWith("/admin") ? "admin" : null;
  if (app && path === `/${app}/login`) {
    return staff(host, carry({ "x-qareeb-app": app }, "/login"));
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
