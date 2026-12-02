import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { updateStore } from "@/lib/store";
import { configureProject } from "@/lib/projects";
import { publicProject } from "@/lib/connections";
export async function PATCH(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {
    const {id} = await params; const body = await req.json();
    const project = await updateStore(data => {
      const index = data.projects.findIndex(item => item.id === id);
      if (index < 0) throw new Error("Project not found");
      return data.projects[index] = configureProject(body, data.projects[index]);
    },{hydrateImages:false});
    return NextResponse.json({project: publicProject(project)});
  } catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Unable to save project"}, {status: 400});}
}
