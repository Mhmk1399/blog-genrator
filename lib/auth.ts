import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { hasLocalSession } from "./local-session";

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hasBearer(req: NextRequest, expected?: string) {
  if (!expected) return false;
  const value = req.headers.get("authorization") || "";
  return value.startsWith("Bearer ") && safeEqual(value.slice(7), expected);
}

export function isAdmin(req: NextRequest) {
  return hasBearer(req, process.env.ADMIN_API_KEY) || hasLocalSession(req);
}
