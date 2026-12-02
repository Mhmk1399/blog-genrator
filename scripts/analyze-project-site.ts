import {loadEnvConfig} from "@next/env";
loadEnvConfig(process.cwd());
async function main(){
  const {readStore,updateStore}=await import("../lib/store");
  const {configureProject}=await import("../lib/projects");
  const {generationProvider}=await import("../lib/providers");
  const {refreshSiteKnowledge}=await import("../lib/site-intelligence");
  const projects=(await readStore()).projects;
  const project=projects.find(item=>item.id===process.argv[2]||item.name.toLowerCase()===process.argv[2]?.toLowerCase())||(projects.length===1?projects[0]:undefined);
  if(!project)throw new Error("Specify a registered project ID or name");
  const configured=await updateStore(data=>{const index=data.projects.findIndex(item=>item.id===project.id);data.projects[index]=configureProject({siteIntelligence:{enabled:true}},data.projects[index]);return structuredClone(data.projects[index]);});
  const result=await refreshSiteKnowledge(configured,generationProvider(configured,true),{force:process.argv.includes("--force")});
  console.log(JSON.stringify({project:result.name,scannedAt:result.siteKnowledge?.scannedAt,pages:result.siteKnowledge?.pages.length,existingArticles:result.siteKnowledge?.articles.length,services:result.siteKnowledge?.analysis.services,clusters:result.editorial?.keywords.length,pillars:result.editorial?.pillars.length,gaps:result.siteKnowledge?.analysis.gaps,warnings:result.siteKnowledge?.warnings,truncated:result.siteKnowledge?.truncated},null,2));
  process.exit(0);
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Site analysis failed");process.exit(1);});
