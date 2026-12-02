import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { supportedModels } from "@/lib/models";
import { readStore, updateStore } from "@/lib/store";
import { configureProject } from "@/lib/projects";
import { publicProject } from "@/lib/connections";
export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  return NextResponse.json({projects: (await readStore({hydrateImages:false})).projects.map(publicProject), supportedModels: supportedModels()}, {headers: {"Cache-Control": "no-store"}});
}
export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {
    const project = configureProject(await req.json());
    await updateStore(data => {data.projects.push(project);},{hydrateImages:false});
    return NextResponse.json({project: publicProject(project)}, {status: 201});
  } catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Unable to save project"}, {status: 400});}
}
export async function PATCH(req: NextRequest) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {
    const body = await req.json();
    const project = await updateStore(data => {
      const index = data.projects.findIndex(item => item.id === body.projectId);
      if (index < 0) throw new Error("Project not found");
      return data.projects[index] = configureProject(body, data.projects[index]);
    },{hydrateImages:false});
    return NextResponse.json({project: publicProject(project)});
  } catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Unable to save project"}, {status: 400});}
}
