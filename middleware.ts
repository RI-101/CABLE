import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

type Role = "boss" | "callcenter" | "pack_manager" | "field";

// Paths that need zero auth (login page, error page, public auth callbacks)
const PUBLIC_PATHS = ["/login", "/unauthorized", "/api/auth"];

// /api/cron is NOT public — protected by CRON_SECRET header check below
const VALID_NEXT_PREFIXES = ["/boss", "/callcenter", "/packmanager", "/onfield", "/field"];

const ROUTE_RULES: Array<{ prefix: string; roles: Role[] }> = [
  { prefix: "/boss",           roles: ["boss"] },
  { prefix: "/callcenter",     roles: ["callcenter", "boss"] },
  { prefix: "/packmanager",    roles: ["pack_manager", "boss"] },
  { prefix: "/onfield",        roles: ["field", "boss"] },
  { prefix: "/field",          roles: ["field", "boss"] },
  { prefix: "/api/automation", roles: ["callcenter", "pack_manager", "boss"] },
  { prefix: "/api/reports",    roles: ["boss"] },
  { prefix: "/api/tamper",     roles: ["boss"] }
];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

function ruleFor(pathname: string) {
  return ROUTE_RULES.find((r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── /api/cron — verified by secret header, not session ──────────
  if (pathname.startsWith("/api/cron")) {
    const secret = process.env.CRON_SECRET;
    const given  = request.headers.get("x-cron-secret");
    if (!secret || given !== secret) {
      return new NextResponse(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { "content-type": "application/json" }
      });
    }
    return NextResponse.next();
  }

  if (isPublic(pathname)) return NextResponse.next();

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        get(name: string) { return request.cookies.get(name)?.value; },
        set(name: string, value: string, options: CookieOptions) {
          request.cookies.set({ name, value, ...options });
          response = NextResponse.next({ request });
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          request.cookies.set({ name, value: "", ...options });
          response = NextResponse.next({ request });
          response.cookies.set({ name, value: "", ...options });
        }
      }
    }
  );

  const { data: { user } } = await supabase.auth.getUser();
  const isApi = pathname.startsWith("/api/");

  if (!user) {
    if (isApi) {
      return new NextResponse(JSON.stringify({ error: "Not authenticated" }), {
        status: 401, headers: { "content-type": "application/json" }
      });
    }
    // Safe redirect: only allow known prefixes in `next` param
    const raw  = request.nextUrl.searchParams.get("next") ?? "";
    const next = VALID_NEXT_PREFIXES.some((p) => raw === p || raw.startsWith(p + "/"))
      ? raw
      : "";
    const url  = request.nextUrl.clone();
    url.pathname = "/login";
    url.search   = next ? `?next=${encodeURIComponent(next)}` : "";
    return NextResponse.redirect(url);
  }

  const rule = ruleFor(pathname);
  if (rule) {
    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const role = profile?.role as Role | undefined;
    if (!role || !rule.roles.includes(role)) {
      if (isApi) {
        return new NextResponse(JSON.stringify({ error: "Forbidden" }), {
          status: 403, headers: { "content-type": "application/json" }
        });
      }
      const url = request.nextUrl.clone();
      url.pathname = "/unauthorized";
      url.search   = "";
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.).*)"
  ]
};
