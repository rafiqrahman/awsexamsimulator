import { NextResponse } from "next/server";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  clearAdminUnlockCookie,
  lockAdminSession,
  parseCookieToken,
} from "@/server/secrets/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const token = parseCookieToken(request);
    lockAdminSession(token);
    const response = NextResponse.json(
      { unlocked: false, message: "Admin vault locked." },
      { headers: { "Cache-Control": "no-store" } }
    );
    return clearAdminUnlockCookie(response);
  } catch (err) {
    return handleRouteError(err);
  }
}
