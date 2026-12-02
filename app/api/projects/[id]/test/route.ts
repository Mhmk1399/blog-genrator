import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { testConnection } from "@/lib/connections";
import { readStore } from "@/lib/store";
export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {
    const {id} = await params;
    const project = (await readStore({hydrateImages:false})).projects.find(item => item.id === id);
    if (!project) return NextResponse.json({error: "Project not found"}, {status: 404});
    return NextResponse.json(await testConnection(project));
  } catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Connection test failed"}, {status: 400});}
}
