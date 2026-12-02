import {loadEnvConfig} from "@next/env";
loadEnvConfig(process.cwd());
async function main(){
  const {updateStore}=await import("../lib/store");
  const {configureProject}=await import("../lib/projects");
  const result=await updateStore(data=>{
    const index=data.projects.findIndex(project=>project.connection?.uriEnv==="CHEETAH_NOVA_MONGODB_URI");
    if(index<0)throw new Error("Connect CheetahNova first");
    const project=data.projects[index],origin=new URL(project.siteUrl).origin;
    const pillars=[
      {id:"booking-systems",title:"Booking system development",url:origin+"/services/development/web-development/booking-system-development",anchorText:"custom booking system development",keywords:["booking system development","online booking system","appointment booking"]},
      {id:"business-websites",title:"Service business websites",url:origin+"/services/development/web-development/service-business-websites",anchorText:"websites for service businesses",keywords:["service business website","small business website","website enquiries"]},
      {id:"workflow-automation",title:"AI workflow automation",url:origin+"/services/development/ai-automation/ai-workflow-automation",anchorText:"business workflow automation",keywords:["business workflow automation","AI automation","customer enquiries"]},
      {id:"technical-seo",title:"Technical SEO",url:origin+"/services/growth/seo/technical-seo",anchorText:"technical SEO services",keywords:["technical SEO","website performance","search visibility"]},
    ];
    const keywords=[
      {id:"booking-guide",primary:"booking system for a service business",secondary:["online appointment booking","booking software","custom booking system"],intent:"commercial",pillarIds:["booking-systems","business-websites"],topics:[
        "How to choose a booking system for a UK service business",
        "What to include in a booking system requirements brief",
        "How to plan booking reminders and cancellation rules",
        "Ready-made booking software or a custom booking system: a practical comparison",
        "How to test a booking system before rolling it out to staff",
        "Connecting online bookings with a service business website",
      ]},
      {id:"business-site-guide",primary:"service business website",secondary:["website enquiries","website booking journey","mobile website usability"],intent:"informational",pillarIds:["business-websites","booking-systems"],topics:[
        "What a service business website needs before investing in more traffic",
        "How to make a website enquiry form easier to complete",
        "Planning a useful service page for a small business website",
        "How to connect website enquiries with a reliable follow-up process",
        "A practical mobile usability checklist for a service business website",
        "When to improve an existing business website and when to rebuild",
      ]},
      {id:"workflow-guide",primary:"business workflow automation",secondary:["enquiry follow-up","AI workflow","business process improvement"],intent:"informational",pillarIds:["workflow-automation","business-websites"],topics:[
        "Which business workflow should you automate first",
        "How to map an enquiry follow-up workflow before automating it",
        "Where human review belongs in an AI-assisted business workflow",
        "A practical checklist for testing a new business automation",
        "How to handle exceptions in an automated customer enquiry process",
        "What to document before connecting your website to other business tools",
      ]},
      {id:"technical-seo-guide",primary:"technical SEO checklist",secondary:["crawlable website","website performance","internal links"],intent:"informational",pillarIds:["technical-seo","business-websites"],topics:[
        "A practical technical SEO checklist for a small business website",
        "How internal links help customers navigate a service business website",
        "What to check when a new website page is not appearing in search",
        "How to prioritise website performance improvements",
        "Planning a website redesign without losing useful page URLs",
        "What a small business should include in a technical SEO brief",
      ]},
    ];
    const postsPerWeek=process.argv.includes("--two-per-week")?2:1;
    data.projects[index]=configureProject({
      articlePrompt:"Write a genuinely useful article for {{audience}} on {{topic}}. Follow the article's editorial brief for keywords, length and internal links. Give a direct answer, specific decision criteria, realistic labelled examples, trade-offs, useful checklists or comparisons, concise conclusion and FAQs. Never invent business results, prices, statistics, clients, testimonials or sources. Use natural UK English, vary sentence structure and terminology, and avoid generic filler.",
      editorial:{wordCountMin:1200,wordCountMax:1700,imageCount:3,pillars,keywords},
      generationCycle:{enabled:true,postsPerWeek,weekdays:postsPerWeek===2?[1,4]:[1],generationTime:"09:00",leadDays:2},
    },project);
    const updated=data.projects[index];
    return {project:updated.name,clusters:updated.editorial!.keywords.length,pillars:updated.editorial!.pillars.length,imagesPerArticle:updated.editorial!.imageCount,postsPerWeek,nextGeneration:updated.generationCycle!.nextRunAt,timezone:updated.publicationTimezone};
  });
  console.log(JSON.stringify(result));process.exit(0);
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Unable to configure the editorial plan");process.exit(1);});
