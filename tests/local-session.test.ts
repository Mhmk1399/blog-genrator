import assert from "node:assert/strict";
import test from "node:test";
import {NextRequest} from "next/server";
import {bootstrapLocalSession,hasLocalSession,localCookieSecure,localLockCookie,sessionCookie} from "../lib/local-session";
import {POST,DELETE} from "../app/api/local-session/route";
test("local launcher signs in on a fresh page and preserves the session on reload without an admin key",async()=>{
 const names=["BLOG_LOCAL_ORIGIN","BLOG_LOCAL_SESSION_SECRET","BLOG_LOCAL_AUTO_LOGIN","NODE_ENV"] as const;
 const before=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 Object.assign(process.env,{BLOG_LOCAL_ORIGIN:"http://localhost:3001",BLOG_LOCAL_SESSION_SECRET:"test-local-session-secret",BLOG_LOCAL_AUTO_LOGIN:"true",NODE_ENV:"test"});
 const req=(headers:Record<string,string>={})=>new NextRequest("http://localhost:3001/api/local-session",{method:"POST",headers:{host:"localhost:3001",origin:"http://localhost:3001","sec-fetch-site":"same-origin","content-type":"application/json",...headers},body:JSON.stringify({local:true})});
 try{
  const result=await POST(req());assert.equal(result.status,200);
  const cookie=result.cookies.get(sessionCookie);assert.ok(cookie?.value);assert.equal(cookie.secure,false);assert.equal(localCookieSecure(),false);
  const reload=new NextRequest("http://localhost:3001/api/dashboard",{headers:{host:"localhost:3001",cookie:sessionCookie+"="+cookie.value}});
  assert.equal(hasLocalSession(reload),true);
  assert.equal(bootstrapLocalSession(req({origin:"https://evil.example","sec-fetch-site":"cross-site"})),null);
  assert.equal(bootstrapLocalSession(req({host:"evil.example"})),null);
  assert.equal(bootstrapLocalSession(req({"sec-fetch-site":"same-site"})),null);
  assert.equal(bootstrapLocalSession(req({cookie:localLockCookie+"=1"})),null);
  const locked=await DELETE();assert.equal(locked.cookies.get(localLockCookie)?.value,"1");
  Object.assign(process.env,{NODE_ENV:"production"});assert.equal(bootstrapLocalSession(req()),null);
  Object.assign(process.env,{NODE_ENV:"test",BLOG_LOCAL_AUTO_LOGIN:"false"});assert.equal(bootstrapLocalSession(req()),null);
 }finally{for(const name of names){if(before[name]===undefined)delete process.env[name];else Object.assign(process.env,{[name]:before[name]});}}
});
