import { NextRequest, NextResponse } from "next/server";
import { exchangeLocalCode, sessionCookie, sessionMaxAge } from "@/lib/local-session";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const session = exchangeLocalCode(req, body?.code);
  if (!session) return NextResponse.json({ error: "Open the editor using the local launcher." }, { status: 401 });
  const response = NextResponse.json({ ok: true });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, session, { httpOnly: true, secure: true, sameSite: "strict", path: "/api", maxAge: sessionMaxAge });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ok: true});
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, "", {httpOnly: true, secure: true, sameSite: "strict", path: "/api", maxAge: 0});
  return response;
}
