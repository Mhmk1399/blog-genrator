import { NextRequest, NextResponse } from "next/server";
import { authorizeDirectCaller, bearerToken } from "@/lib/caller-auth";
import { createPersistentDirectDrafts } from "@/lib/direct-generation";
import { createPreviewToken } from "@/lib/preview-token";

export async function POST(req: NextRequest) {
  const caller = authorizeDirectCaller(
    req.headers.get("x-blog-caller") || "",
    bearerToken(req.headers.get("authorization")),
    process.env.BLOG_GENERATOR_CALLERS_JSON,
  );
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    const requests = Array.isArray(body.requests) ? body.requests : [body];
    const outcomes = await createPersistentDirectDrafts(caller, requests);
    const appUrl = process.env.APP_URL?.replace(/\/$/, "");
    const withPreviews = outcomes.map((item) => {
      if (!("jobId" in item) || !item.jobId || !appUrl || !process.env.PREVIEW_SIGNING_SECRET) return item;
      return { ...item, previewUrl: `${appUrl}/preview/${item.jobId}?token=${encodeURIComponent(createPreviewToken(String(item.jobId)))}` };
    });
    return NextResponse.json({ outcomes: withPreviews }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid request" }, { status: 400 });
  }
}
