import { NextResponse, type NextRequest } from "next/server";
import { z, type ZodTypeAny } from "zod";
import { getSessionUser, type Role, type SessionUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Helpers for API route handlers.
 *
 * Pattern:
 *   export const POST = withApiHandler(async (req, ctx) => {
 *     const user = await requireApiAuth(['callcenter', 'boss']);
 *     const body = await parseJson(req, MySchema);
 *     ...
 *     return ok({ id });
 *   });
 */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function ok<T>(body: T, status = 200) {
  return NextResponse.json(body, { status });
}

export function err(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

export async function requireApiAuth(allowed: Role[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Not authenticated");
  if (!allowed.includes(user.role)) throw new ApiError(403, "Forbidden");
  return user;
}

export async function parseJson<S extends ZodTypeAny>(
  request: NextRequest,
  schema: S
): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, "Invalid JSON body");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid input";
    throw new ApiError(400, msg);
  }
  return parsed.data;
}

export function parseQuery<S extends ZodTypeAny>(
  request: NextRequest,
  schema: S
): z.infer<S> {
  const obj: Record<string, string> = {};
  request.nextUrl.searchParams.forEach((v, k) => {
    obj[k] = v;
  });
  const parsed = schema.safeParse(obj);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid query";
    throw new ApiError(400, msg);
  }
  return parsed.data;
}

/**
 * Wraps a handler to:
 *  - catch ApiError and serialize as JSON
 *  - rate limit per user (or IP if unauthenticated)
 *  - never leak stack traces
 */
export function withApi<TArgs extends unknown[]>(
  handler: (request: NextRequest, ...args: TArgs) => Promise<Response>
) {
  return async (request: NextRequest, ...args: TArgs): Promise<Response> => {
    try {
      const user = await getSessionUser();
      const key = user?.id ?? request.headers.get("x-forwarded-for") ?? "anon";
      const rl = rateLimit(key);
      if (!rl.ok) return err(429, "Too many requests");

      return await handler(request, ...args);
    } catch (e) {
      if (e instanceof ApiError) return err(e.status, e.message);
      console.error("[api] unhandled error", e);
      return err(500, "Internal error");
    }
  };
}

export function clientInfo(request: NextRequest) {
  return {
    ip:
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      null,
    user_agent: request.headers.get("user-agent")
  };
}
