import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { decideJob } from "@/lib/decisions";
export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {const {id} = await params; const result = await decideJob(id, await req.json(), "dashboard"); return NextResponse.json(result, {status: result.error ? 409 : 200});}
  catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Unable to save decision"}, {status: 400});}
}
