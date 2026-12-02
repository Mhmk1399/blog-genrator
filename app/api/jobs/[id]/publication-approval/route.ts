import { NextRequest, NextResponse } from "next/server";
import { hasBearer } from "@/lib/auth";
import { approvePublication } from "@/lib/publication-approval";
import { updateStore } from "@/lib/store";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!hasBearer(req, process.env.PUBLICATION_APPROVAL_SECRET)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    const result = await updateStore((data) => {
      const job = data.jobs.find((item) => item.id === id);
      if (!job) throw new Error("Job not found");
      const project = data.projects.find((item) => item.id === job.projectId);
      if (!project) throw new Error("Project not found");
      return approvePublication(job, project);
    });
    if (result.error) return NextResponse.json({ error: result.error, job: result.job }, { status: 409 });
    return NextResponse.json({ job: result.job, activation: "disabled", message: "Approval recorded. No live schedule or publication was activated." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Approval failed";
    return NextResponse.json({ error: message }, { status: message.includes("elapsed") ? 409 : 400 });
  }
}
