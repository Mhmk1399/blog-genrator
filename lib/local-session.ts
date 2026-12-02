import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";

export const sessionCookie = "blog-local-session";
export const localLockCookie = "blog-local-locked";
export const sessionMaxAge = 8 * 60 * 60;

function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function localRequest(req: NextRequest) {
  const origin = process.env.BLOG_LOCAL_ORIGIN;
  if (!origin || !process.env.BLOG_LOCAL_SESSION_SECRET || req.headers.get("host") !== new URL(origin).host) return false;
  const supplied = req.headers.get("origin");
  return supplied ? supplied === origin : req.method === "GET" || req.method === "HEAD";
}

export function exchangeLocalCode(req: NextRequest, code: unknown) {
  const expected = process.env.BLOG_LOCAL_OPEN_CODE;
  if (!expected || !localRequest(req) || typeof code !== "string" || !equal(code, expected)) return null;
  const claim = createHash("sha256").update(expected).digest("hex");
  try {
    closeSync(openSync(join(tmpdir(), "blog-editor-" + claim), "wx", 0o600));
  } catch {
    return null;
  }
  return issueLocalSession();
}

function issueLocalSession(){const expires=String(Date.now()+sessionMaxAge*1000);return expires+"."+sign(expires);}

export function bootstrapLocalSession(req:NextRequest){
  if(process.env.BLOG_LOCAL_AUTO_LOGIN!=="true"||process.env.NODE_ENV==="production"||!localRequest(req)||req.method!=="POST"||req.headers.get("origin")!==process.env.BLOG_LOCAL_ORIGIN||req.headers.get("sec-fetch-site")!=="same-origin"||req.cookies.get(localLockCookie)?.value)return null;
  const origin=new URL(process.env.BLOG_LOCAL_ORIGIN!);
  if(!["localhost","127.0.0.1","[::1]"].includes(origin.hostname))return null;
  return issueLocalSession();
}

export function localCookieSecure(){
  try{const u=new URL(process.env.BLOG_LOCAL_ORIGIN||"");return !(u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname));}catch{return true;}
}

function sign(expires: string) {
  return createHmac("sha256", process.env.BLOG_LOCAL_SESSION_SECRET!).update(expires).digest("base64url");
}

export function hasLocalSession(req: NextRequest) {
  if (!localRequest(req)) return false;
  const token = req.cookies.get(sessionCookie)?.value || "";
  const [expires, signature, extra] = token.split(".");
  return !extra && /^\d{13}$/.test(expires) && Number(expires) > Date.now() && !!signature && equal(signature, sign(expires));
}
