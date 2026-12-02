import { load } from "cheerio";
import type {GenerationJob, ProjectProfile} from "./types";
import type {GenerationProvider} from "./providers";
export interface ImageSlot {role:"cover"|"inline";sectionId?:string;caption:string;subject:string}
export function imagePlan(job:GenerationJob):ImageSlot[] {
  const count=job.editorial?.imageCount||1,$=load(job.articleHtml),headings=$("h2,h3,h4,h5,h6").toArray().map((element,index)=>({id:"section-"+(index+1),title:$(element).text().trim(),tag:element.tagName})).filter(heading=>heading.tag==="h2");
  const slots:ImageSlot[]=[{role:"cover",caption:"",subject:job.topic+". Wide editorial cover photograph with a clear focal point and generous composition. No lettering or logos."}];
  for(let index=0;index<count-1;index++){
    const sectionIndex=Math.min(Math.max(0,headings.length-1),Math.floor((index+1)*headings.length/count));
    const title=headings[sectionIndex]?.title||job.topic;
    slots.push({role:"inline",sectionId:headings[sectionIndex]?.id||"section-1",caption:"Illustration: "+title,subject:job.topic+". Supporting editorial visual for the section: "+title+". Show a different, specific scene from the cover. No readable text, numbers or logos."});
  }
  return slots;
}
export async function fillImageSet(job:GenerationJob,project:ProjectProfile,provider:GenerationProvider,revision:number,onImage?:()=>Promise<void>){
  const plan=imagePlan(job);
  for(let index=0;index<plan.length;index++){
    const slot=plan[index];
    const existing=job.images.find((image,position)=>(image.role===slot.role && image.sectionId===slot.sectionId)||(!image.role && index===0 && position===0));
    if(existing){existing.role=slot.role;existing.sectionId=slot.sectionId;existing.caption=slot.caption;continue;}
    const image=await provider.generateImage({...project,imageStyle:project.imageStyle+(slot.role==="cover"?"\nLandscape hero composition; polished magazine photography.":"\nSupporting editorial scene; preserve the cover's visual palette.")},slot.subject,revision+index);
    image.role=slot.role;image.sectionId=slot.sectionId;image.caption=slot.caption;
    image.alt=slot.role==="cover"?job.topic:(slot.subject.split(". Supporting")[0]+" — "+slot.caption.replace(/^Illustration: /,""));
    job.images.push(image);
    if(onImage)await onImage();
  }
}
