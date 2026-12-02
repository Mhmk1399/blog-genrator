import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { integrationStatus, readDashboard } from "@/lib/dashboard";
export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {
    const data = await readDashboard();
    return NextResponse.json({projects: data.projects, jobs: data.jobs, integrations: {...integrationStatus(), workerHeartbeat: data.meta?.workerHeartbeat, workerError: data.meta?.workerError}}, {headers: {"Cache-Control": "no-store"}});
  } catch {return NextResponse.json({error: "Central archive is unavailable. Check the database connection."}, {status: 503});}
}
