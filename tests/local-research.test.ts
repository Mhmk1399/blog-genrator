import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {projectPageFetcher,fetchPublicPage} from "../lib/site-crawler";
import type {ProjectProfile} from "../lib/types";
test("local research is project-controlled, loopback-only and unavailable in production",async()=>{
 const paths:string[]=[];
 const server=createServer((req,res)=>{paths.push(req.url||"");if(req.url==="/redirect"){res.writeHead(302,{location:"http://127.0.0.1:9/"});res.end();}else{res.writeHead(200,{"content-type":"text/html"});res.end("<main>Public page</main>");}});
 await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
 const origin="http://localhost:"+(server.address() as AddressInfo).port;
 const before={origin:process.env.BLOG_LOCAL_ORIGIN,mode:process.env.NODE_ENV};
 Object.assign(process.env,{BLOG_LOCAL_ORIGIN:"http://localhost:3001",NODE_ENV:"test"});
 const project={id:"local-project",siteUrl:origin,connection:{localResearchAllowed:true}} as ProjectProfile;
 try{
  await assert.rejects(fetchPublicPage(origin+"/ok",origin),/public project origin/);
  const fetcher=projectPageFetcher(project);
  assert.equal((await fetcher(origin+"/ok",origin)).status,200);
  await assert.rejects(fetcher(origin+"/api/private",origin),/public pages only/);
  await assert.rejects(fetcher(origin+"/redirect",origin),/public project origin/);
  await assert.rejects(projectPageFetcher({...project,connection:{localResearchAllowed:false}})(origin+"/ok",origin),/public project origin/);
  Object.assign(process.env,{NODE_ENV:"production"});
  await assert.rejects(projectPageFetcher(project)(origin+"/ok",origin),/public project origin/);
  assert.deepEqual(paths,["/ok","/redirect"]);
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  if(before.origin===undefined)delete process.env.BLOG_LOCAL_ORIGIN;else process.env.BLOG_LOCAL_ORIGIN=before.origin;
  if(before.mode===undefined)Reflect.deleteProperty(process.env,"NODE_ENV");else Object.assign(process.env,{NODE_ENV:before.mode});
 }
});
