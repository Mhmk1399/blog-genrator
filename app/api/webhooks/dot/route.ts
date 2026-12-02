import { NextRequest, NextResponse } from "next/server";
import { hasBearer } from "@/lib/auth";
import { ingestDotRequests } from "@/lib/dot-ingest";
import { updateStore } from "@/lib/store";

export async function POST(req: NextRequest) {
  if (!hasBearer(req, process.env.DOT_WEBHOOK_SECRET)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    const requests = Array.isArray(body.requests) ? body.requests : [body];
    if (!requests.length) throw new Error("At least one request is required");
    const fallbackDeliveryId = requests.length === 1 ? req.headers.get("x-delivery-id") || "" : "";
    const outcomes = await updateStore((data) => ingestDotRequests(data, requests, fallbackDeliveryId));
    return NextResponse.json({ outcomes }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid request" }, { status: 400 });
  }
}
