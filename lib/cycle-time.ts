import { resolvePublicationInstant } from "./publication-date";
import type {GenerationCycle, ProjectProfile} from "./types";
export function localDate(now:Date,timezone:string) {
  const values=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now).map(item=>[item.type,item.value]));
  return values.year+"-"+values.month+"-"+values.day;
}
export function addDays(date:string,days:number) {
  const value=new Date(date+"T12:00:00Z");value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);
}
export function nextCycleInstant(cycle:Pick<GenerationCycle,"weekdays"|"generationTime">,timezone:string,now=new Date()) {
  const current=localDate(now,timezone);
  for(let offset=0;offset<16;offset++){
    const date=addDays(current,offset),weekday=new Date(date+"T12:00:00Z").getUTCDay();
    if(!cycle.weekdays.includes(weekday))continue;
    try {const instant=resolvePublicationInstant(date,cycle.generationTime,timezone);if(instant>now)return instant.toISOString();} catch {}
  }
  throw new Error("No valid weekly generation slot was found in the project timezone");
}
export function configureCycle(value:unknown,project:ProjectProfile,now=new Date()):GenerationCycle {
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Provide generation cycle settings");
  const input=value as Partial<GenerationCycle>;
  const postsPerWeek=input.postsPerWeek??project.generationCycle?.postsPerWeek??1;
  if(![1,2].includes(postsPerWeek))throw new Error("Choose one or two articles per week");
  const cycle:GenerationCycle={
    enabled:typeof input.enabled==="boolean"?input.enabled:project.generationCycle?.enabled||false,
    postsPerWeek,
    weekdays:input.weekdays??(input.postsPerWeek!==undefined && input.postsPerWeek!==project.generationCycle?.postsPerWeek ? postsPerWeek===2?[1,4]:[1] : project.generationCycle?.weekdays || (postsPerWeek===2?[1,4]:[1])),
    generationTime:input.generationTime??project.generationCycle?.generationTime??"09:00",
    leadDays:input.leadDays??project.generationCycle?.leadDays??2,
    lastRunAt:project.generationCycle?.lastRunAt,lastJobId:project.generationCycle?.lastJobId,lastError:project.generationCycle?.lastError,
  };
  if(!Array.isArray(cycle.weekdays)||cycle.weekdays.length!==postsPerWeek||new Set(cycle.weekdays).size!==postsPerWeek||cycle.weekdays.some(day=>!Number.isInteger(day)||day<0||day>6))throw new Error("Select "+postsPerWeek+" distinct weekday(s)");
  if(typeof cycle.generationTime!=="string"||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cycle.generationTime))throw new Error("Generation time must be HH:mm");
  if(!Number.isInteger(cycle.leadDays)||cycle.leadDays<1||cycle.leadDays>14)throw new Error("Choose a publication lead time between one and 14 days");
  if(cycle.enabled && !project.siteIntelligence?.enabled && !project.editorial?.keywords.some(cluster=>cluster.topics.length))throw new Error("Add keyword clusters with an unused topic queue before enabling automation");
  if(cycle.enabled && !project.telegramEnabled)throw new Error("Enable this project's Telegram reviews before enabling automatic drafts");
  cycle.nextRunAt=cycle.enabled?nextCycleInstant(cycle,project.publicationTimezone,now):undefined;
  return cycle;
}
