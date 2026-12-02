import { NextRequest, NextResponse } from "next/server";
import { hasBearer } from "@/lib/auth";
import { MockPublicationAdapter, runApprovedPublication } from "@/lib/publisher";
import { updateStore } from "@/lib/store";
import { deliverToDestination } from "@/lib/destination";
import { runDuePublications } from "@/lib/decisions";
export async function POST(req: NextRequest) {
  if (!hasBearer(req, process.env.RUNNER_SECRET)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  if (process.env.ENABLE_PUBLICATION_RUNNER !== "true") return NextResponse.json({error: "Publication runner is disabled"}, {status: 503});
  try {
    const body = await req.json().catch(() => ({}));
    if (!body.jobId) return NextResponse.json(await runDuePublications());
    const result = await updateStore(async data => {
      const job = data.jobs.find(item => item.id === body.jobId);
      const project = data.projects.find(item => item.id === job?.projectId);
      if (!job || !project) throw new Error("Article or project not found");
      if (project.publisher.adapter === "successvan-mongodb") {
        if (!job.publication.scheduledFor || new Date(job.publication.scheduledFor) > new Date()) throw new Error("Article is not due yet");
        return deliverToDestination(project, job);
      }
      return runApprovedPublication(data, String(body.jobId), new MockPublicationAdapter(), new Date(), Number(process.env.PUBLICATION_RUNNER_WINDOW_MINUTES || 60));
    });
    return NextResponse.json({jobId: result.job.id, runStatus: result.job.publication.runStatus, externalId: result.job.publication.externalId, idempotent: result.idempotent, simulation: result.simulation});
  } catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Runner failed"}, {status: 400});}
}
