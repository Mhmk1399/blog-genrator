import { readFile, writeFile, mkdir, chmod } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { parse } from "dotenv";
async function saveEnv(file: string, updates: Record<string,string>, remove: string[] = []) {
  let content = await readFile(file,"utf8").catch(()=>"");
  for (const key of remove) content = content.replace(new RegExp(`^${key}=.*\\n?`,"m"),"");
  for (const [key,value] of Object.entries(updates)) {
    const line = `${key}=${JSON.stringify(value)}`; const pattern = new RegExp(`^${key}=.*$`,"m");
    content = pattern.test(content) ? content.replace(pattern,()=>line) : content.trimEnd()+"\n"+line+"\n";
  }
  await writeFile(file,content,{mode:0o600}); await chmod(file,0o600);
}
async function main() {
  const targetPath = resolve(process.argv[2] || "../chetahNova");
  const reset = process.argv.includes("--reset-dashboard");
  const target = parse(await readFile(resolve(targetPath,".env")));
  const current = parse(await readFile(resolve(".env")));
  const uri = target.MONGODB_URI || target.NEXT_PUBLIC_MONGODB_URI;
  if (!uri) throw new Error("Cheetah Nova database address is missing");
  const updates = {CHEETAH_NOVA_MONGODB_URI:uri};
  await saveEnv(resolve(".env"),updates);
  Object.assign(process.env,current,updates);
  const {configureProject} = await import("../lib/projects");
  const {testConnection} = await import("../lib/connections");
  const {readStore,updateStore} = await import("../lib/store");
  const existing = (await readStore()).projects.find(project=>project.connection?.uriEnv==="CHEETAH_NOVA_MONGODB_URI");
  const project = configureProject({
    name:"CheetahNova",brand:"CheetahNova",siteUrl:"https://www.cheetahnova.uk",language:"English (UK)",
    audience:"Small and medium service businesses choosing practical websites, booking systems and workflow automation",
    uriEnv:"CHEETAH_NOVA_MONGODB_URI",collectionName:"blogs",mediaStorage:"mongodb",
    publisher:{adapter:"successvan-mongodb",enabled:true,destination:"CheetahNova · blogs"},telegramEnabled:true,
    publicationTimezone:"Europe/London",publicationTime:"09:00",
    approvedFacts:[
      "CheetahNova's canonical website is https://www.cheetahnova.uk.",
      "CheetahNova offers web development, app development, e-commerce development and AI automation services.",
      "CheetahNova lists web design, UI/UX design, brand identity, SEO and security services.",
      "Booking system development is a listed service at https://www.cheetahnova.uk/services/development/web-development/booking-system-development.",
      "Business website services are described at https://www.cheetahnova.uk/services/development/web-development/service-business-websites.",
    ],
    systemPrompt:"You are CheetahNova's editorial writer. Use natural UK English, verified brand facts and practical explanations. Never invent results, prices, statistics, clients, testimonials, credentials, citations or service guarantees. Do not frame generic examples as our real case studies. Do not mention private workflow instructions in reader-facing copy. Human approval is required for publication.",
    articlePrompt:"Write a complete 900–1200 word useful article for {{audience}} on {{topic}}. Open with a direct answer, use descriptive H2 sections and concrete decision criteria, explain trade-offs and limits, add a short conclusion and 3–5 useful FAQs. Label hypothetical examples explicitly. Include only relevant same-site service links from approved facts, with descriptive anchor text. Avoid generic introductions, exaggerated promises, keyword stuffing and boilerplate about AI. Return a specific SEO title, concise description and readable slug.",
    imageStyle:"Premium editorial photograph for a modern digital agency: realistic service-business workspace, warm natural light, restrained charcoal and amber palette, clean composition, no lettering, no logos, no readable screen text",
  },existing);
  const connection = await testConnection(project);
  let removed = {projects:0,articles:0};
  if (reset) {
    const snapshot = await readStore();
    await mkdir(resolve(".data/backups"),{recursive:true});
    await writeFile(resolve(`.data/backups/dashboard-before-cheetahnova-${Date.now()}.json`),JSON.stringify(snapshot),{mode:0o600});
  }
  await updateStore(data=>{
    if (reset) {removed={projects:data.projects.length,articles:data.jobs.length};data.projects=[project];data.jobs=[];}
    else {const index=data.projects.findIndex(item=>item.id===project.id);if(index<0)data.projects.push(project);else data.projects[index]=project;}
  });
  if (reset) {
    // Prevent legacy setup/migration from resurrecting the discarded dashboard examples.
    await writeFile(resolve(".data/blog-generator.json"),JSON.stringify({projects:[project],jobs:[]},null,2),{mode:0o600});
  }
  let callers: Record<string,{secret:string;projectIds:string[]}> = {};
  try {callers=JSON.parse(current.BLOG_GENERATOR_CALLERS_JSON || "{}");} catch {throw new Error("Repair the direct caller registry before connecting this application");}
  const secret = callers.cheetahnova?.secret || randomBytes(32).toString("base64url");
  // Retire stale project allowlists during an explicitly requested dashboard reset.
  if (reset) callers = {};
  callers.cheetahnova={secret,projectIds:[project.id]};
  await saveEnv(resolve(".env"),{BLOG_GENERATOR_CALLERS_JSON:JSON.stringify(callers)});
  const jwt = target.JWT_SECRET || target.NEXT_PUBLIC_JWT_SECRET;
  const targetUpdates: Record<string,string> = {MONGODB_URI:uri,BLOG_GENERATOR_URL:/^https:\/\//.test(current.APP_URL || "") ? current.APP_URL : "http://127.0.0.1:3250",BLOG_GENERATOR_CALLER_ID:"cheetahnova",BLOG_GENERATOR_CALLER_SECRET:secret,BLOG_GENERATOR_PROJECT_ID:project.id};
  if (jwt) targetUpdates.JWT_SECRET=jwt;
  // The destination UI's optional draft-request tab stays at its current setting.
  await saveEnv(resolve(targetPath,".env"),targetUpdates,["NEXT_PUBLIC_MONGODB_URI","NEXT_PUBLIC_JWT_SECRET"]);
  const fresh = await readStore();
  console.log(JSON.stringify({configured:true,project:project.name,connection:connection.ok,mediaStorage:"mongodb",removed,remainingProjects:fresh.projects.length,remainingArticles:fresh.jobs.length,callerLinked:true}));
  process.exit(0);
}
void main().catch(()=>{console.error("CheetahNova setup failed. Check source configuration and database connectivity. Credentials were not printed.");process.exit(1);});
