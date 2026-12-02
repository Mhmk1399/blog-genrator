import { NextRequest, NextResponse } from "next/server";
import { bootstrapLocalSession,exchangeLocalCode, sessionCookie, sessionMaxAge,localCookieSecure,localLockCookie } from "@/lib/local-session";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const session = body?.local===true?bootstrapLocalSession(req):exchangeLocalCode(req, body?.code);
  if (!session) return NextResponse.json({ error: "Open the editor using the local launcher." }, { status: 401 });
  const response = NextResponse.json({ ok: true });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, session, { httpOnly: true, secure: localCookieSecure(), sameSite: "strict", path: "/api", maxAge: sessionMaxAge });
  response.cookies.set(localLockCookie,"",{httpOnly:true,secure:localCookieSecure(),sameSite:"strict",path:"/api",maxAge:0});
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ok: true});
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, "", {httpOnly: true, secure: localCookieSecure(), sameSite: "strict", path: "/api", maxAge: 0});
  response.cookies.set(localLockCookie,"1",{httpOnly:true,secure:localCookieSecure(),sameSite:"strict",path:"/api",maxAge:sessionMaxAge});
  return response;
}
