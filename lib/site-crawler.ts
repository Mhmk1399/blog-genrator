import {lookup} from "node:dns/promises";
import {BlockList,isIP} from "node:net";
import {request as httpsRequest} from "node:https";
import {request as httpRequest} from "node:http";
import {load} from "cheerio";
import type {ProjectProfile,SitePage} from "./types";
const blocked=new BlockList();
for(const [address,prefix] of [["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4]] as const)blocked.addSubnet(address,prefix,"ipv4");
export function publicAddress(address:string){
  const family=isIP(address);
  if(family===4)return !blocked.check(address,"ipv4");
  if(family===6)return /^[23][a-f0-9]{0,3}:/i.test(address)&&!/^2001:(?:db8|0):/i.test(address);
  return false;
}
export function sameSiteOrigin(value:string,origin:string){
  try{const a=new URL(value),b=new URL(origin);return a.protocol===b.protocol&&a.port===b.port&&a.hostname.replace(/^www\./,"")===b.hostname.replace(/^www\./,"");}catch{return false;}
}
export function normalizeSiteUrl(value:string,origin:string){
  try{
    const url=new URL(value,origin);
    if(!sameSiteOrigin(url.href,origin)||url.username||url.password||!["https:","http:"].includes(url.protocol)||url.search||url.port&&!["80","443"].includes(url.port)&&!isLoopbackOrigin(origin))return null;
    url.hash="";url.host=new URL(origin).host;
    const path=decodeURIComponent(url.pathname);
    if(/(?:^|\/)(?:api|auth|login|logout|signup|register|admin|dashboard|studio|account|crm|my-tickets|preview|search|cart|checkout)(?:\/|$)|\.(?:png|jpe?g|webp|svg|gif|pdf|zip|xml|json|js|css|woff2?)$/i.test(path))return null;
    return url.href;
  }catch{return null;}
}
export interface PageResponse {url:string;status:number;type:string;text:string;robots?:string}
export function isLoopbackOrigin(value:string){try{const u=new URL(value);return u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname)&&!u.username&&!u.password;}catch{return false;}}
export async function fetchPublicPage(value:string,origin:string,redirects=0,localOrigin?:string):Promise<PageResponse>{
  const url=new URL(value);
  const local=localOrigin===origin&&url.origin===origin&&isLoopbackOrigin(origin);
  if(local&&(url.search||/(?:^|\/)(?:api|admin|auth|login|logout|signup|register|studio|dashboard|account|cart|checkout)(?:\/|$)/i.test(decodeURIComponent(url.pathname))))throw new Error("Local research reads public pages only");
  if(!sameSiteOrigin(url.href,origin)||url.username||url.password||!["https:","http:"].includes(url.protocol)||url.port&&!["80","443"].includes(url.port)&&!local)throw new Error("Site scan refused a URL outside the public project origin");
  const hostname=url.hostname.replace(/^\[|\]$/g,"");
  const addresses=local?[{address:hostname==="::1"?"::1":"127.0.0.1",family:hostname==="::1"?6:4}]:isIP(hostname)?[{address:hostname,family:isIP(hostname)}]:await lookup(hostname,{all:true});
  if(!addresses.length||(!local&&addresses.some(item=>!publicAddress(item.address))))throw new Error("Site scan requires a public internet address or an explicitly configured local project");
  const selected=addresses[0];
  return new Promise<PageResponse>((resolve,reject)=>{
    const req=(url.protocol==="https:"?httpsRequest:httpRequest)(url,{
      method:"GET",headers:{"user-agent":"DraftStudioBot/1.0 (project editorial research)","accept":"text/html,application/xml,text/xml,text/plain","accept-encoding":"identity"},
      // Pin the validated address, including redirects, to prevent DNS rebinding.
      lookup:(_hostname,options,callback)=>{
        if(options.all)callback(null,[{address:selected.address,family:selected.family}]);
        else callback(null,selected.address,selected.family);
      },
    },res=>{
      const status=res.statusCode||500;
      if(status>=300&&status<400&&res.headers.location){
        res.resume();
        if(redirects>=4){reject(new Error("Too many site redirects"));return;}
        fetchPublicPage(new URL(res.headers.location,url).href,origin,redirects+1,localOrigin).then(resolve,reject);return;
      }
      const chunks:Buffer[]=[];let size=0;
      res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>2_000_000){res.destroy(new Error("Page exceeded scan size limit"));return;}chunks.push(chunk);});
      res.on("error",()=>reject(new Error("Site response could not be read")));
      res.on("end",()=>resolve({url:url.href,status,type:String(res.headers["content-type"]||""),robots:String(res.headers["x-robots-tag"]||""),text:Buffer.concat(chunks).toString("utf8")}));
    });
    const timer=setTimeout(()=>req.destroy(new Error("Site request timed out")),12_000);
    req.once("close",()=>clearTimeout(timer));req.on("error",()=>reject(new Error("Public site could not be reached")));req.end();
  });
}
export type PageFetcher=typeof fetchPublicPage;
export function robotsAllows(text:string,path:string){
  const groups:Array<{agents:string[];rules:Array<{allow:boolean;path:string}>}>=[];
  let current:{agents:string[];rules:Array<{allow:boolean;path:string}>}|undefined,hasRules=false;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.split("#")[0].trim(),split=line.indexOf(":");if(split<0)continue;
    const key=line.slice(0,split).toLowerCase(),value=line.slice(split+1).trim();
    if(key==="user-agent"){
      if(!current||hasRules){current={agents:[],rules:[]};groups.push(current);hasRules=false;}
      current.agents.push(value.toLowerCase());
    }else if(current&&["allow","disallow"].includes(key)){hasRules=true;if(value)current.rules.push({allow:key==="allow",path:value});}
  }
  const exact=groups.filter(group=>group.agents.some(agent=>agent!=="*"&&"draftstudiobot".includes(agent)));
  const rules=(exact.length?exact:groups.filter(group=>group.agents.includes("*"))).flatMap(group=>group.rules).filter(rule=>{
    const pattern="^"+rule.path.split("*").map(piece=>piece.replace(/[.+?^{}$()|[\]\\]/g,"\\$&")).join(".*").replace(/\\\$$/,"$");
    return new RegExp(pattern).test(path);
  }).sort((a,b)=>b.path.length-a.path.length||Number(b.allow)-Number(a.allow));
  return rules[0]?.allow??true;
}
export function extractSitePage(response:PageResponse,origin:string):SitePage|null{
  const $=load(response.text),robots=[$('meta[name="robots"]').attr("content"),$('meta[name="googlebot"]').attr("content"),response.robots].join(" ");
  if(/\b(?:noindex|none)\b/i.test(robots))return null;
  const canonical=new URL($('link[rel="canonical"]').attr("href")||response.url,response.url);
  if(!sameSiteOrigin(canonical.href,origin))return null;
  const links=$("a[href]").toArray().map(element=>normalizeSiteUrl($(element).attr("href")||"",origin)).filter((url):url is string=>!!url);
  const title=$("title").first().text().trim().slice(0,240),description=$('meta[name="description"]').attr("content")?.slice(0,600)||"";
  const articleSchema=$('script[type="application/ld+json"]').text();
  const kind=/BlogPosting|NewsArticle|"@type"\s*:\s*"Article"/i.test(articleSchema)||/\/(?:blog|articles|insights)\/[^/]+/.test(new URL(response.url).pathname)?"article":/\/services?\//.test(new URL(response.url).pathname)?"service":"page";
  $("script,style,noscript,nav,header,footer,form,aside,[aria-hidden='true']").remove();
  const content=$("main").length?$("main"):$("body");
  const text=content.text().replace(/\s+/g," ").trim();
  return {url:normalizeSiteUrl(response.url,origin)||response.url,canonical:canonical.href,title,description,kind,headings:content.find("h1,h2,h3").toArray().map(element=>$(element).text().trim().slice(0,240)).slice(0,30),text:text.slice(0,9000),wordCount:text.split(/\s+/).filter(Boolean).length,links:[...new Set(links)].slice(0,120)};
}
export function projectPageFetcher(project:ProjectProfile):PageFetcher{
  const origin=new URL(project.siteUrl).origin;
  const localOrigin=project.connection?.localResearchAllowed&&process.env.NODE_ENV!=="production"&&isLoopbackOrigin(process.env.BLOG_LOCAL_ORIGIN||"")&&isLoopbackOrigin(origin)?origin:undefined;
  return (value,siteOrigin,redirects=0)=>fetchPublicPage(value,siteOrigin,redirects,localOrigin);
}
export async function crawlSite(project:ProjectProfile,fetcher:PageFetcher=projectPageFetcher(project)){
  const origin=new URL(project.siteUrl).origin,maxPages=project.siteIntelligence?.maxPages||40;
  const pages:SitePage[]=[],warnings:string[]=[],seen=new Set<string>(),queue:string[]=[],maps:string[]=[origin+"/sitemap.xml"];
  const robots=await fetcher(origin+"/robots.txt",origin);
  if(robots.status!==404&&robots.status!==410&&(robots.status!==200||!robots.type.includes("text")))throw new Error("Cannot verify robots.txt; site scan stopped");
  const rules=robots.status===200?robots.text:"";
  for(const match of rules.matchAll(/^Sitemap:\s*(\S+)/gim))try{const url=new URL(match[1]);if(sameSiteOrigin(url.href,origin)){url.host=new URL(origin).host;maps.push(url.href);}}catch{}
  const offer=(value:string)=>{const url=normalizeSiteUrl(value,origin);if(url&&!seen.has(url)&&!queue.includes(url)&&queue.length<2000&&robotsAllows(rules,new URL(url).pathname))queue.push(url);};
  offer(project.siteUrl);for(const pillar of project.editorial?.pillars||[])offer(pillar.url);
  const mapSeen=new Set<string>();
  for(let i=0;i<maps.length&&i<12;i++){
    const url=maps[i];if(mapSeen.has(url))continue;mapSeen.add(url);
    try{
      if(!robotsAllows(rules,new URL(url).pathname))continue;
      const response=await fetcher(url,origin);if(response.status!==200)continue;
      const $=load(response.text,{xml:true});
      const index=$("sitemapindex").length>0;
      $("loc").each((_i,element)=>{const value=$(element).text().trim();try{if(index&&sameSiteOrigin(value,origin)&&maps.length<20){const map=new URL(value);map.host=new URL(origin).host;maps.push(map.href);}else if(!index)offer(value);}catch{}});
    }catch{warnings.push("A sitemap could not be read.");}
  }
  const priority=(url:string)=>url===new URL(project.siteUrl).href?100:project.editorial?.pillars.some(page=>page.url===url)?90:/\/(?:blog|articles|insights)(?:\/|$)/.test(url)?80:/\/services\//.test(url)?60:0;
  queue.sort((a,b)=>priority(b)-priority(a));
  while(queue.length&&pages.length<maxPages&&seen.size<maxPages*2){
    const batch=queue.splice(0,3).filter(url=>!seen.has(url));batch.forEach(url=>seen.add(url));
    const results=await Promise.allSettled(batch.map(url=>fetcher(url,origin)));
    for(let i=0;i<results.length;i++){
      const result=results[i];
      if(result.status==="rejected"){warnings.push("A public page could not be fetched: "+new URL(batch[i]).pathname);continue;}
      if(result.value.status!==200||!result.value.type.includes("text/html"))continue;
      try{
        const page=extractSitePage(result.value,origin);if(!page)continue;
        if(!pages.some(existing=>existing.canonical===page.canonical)&&pages.length<maxPages)pages.push(page);
        for(const link of page.links)offer(link);
      }catch{warnings.push("A page had invalid metadata: "+new URL(batch[i]).pathname);}
    }
  }
  if(!pages.length)throw new Error("No public indexable pages could be read from this project");
  return {pages,articleUrls:[...new Set([...seen,...queue])].filter(url=>/\/(?:blog|articles|insights)\/[^/]+/.test(new URL(url).pathname)),warnings:[...new Set(warnings)],discoveredUrls:seen.size+queue.length,truncated:queue.length>0};
}
