import { createHmac, timingSafeEqual } from "node:crypto";

function signature(payload: string) {
  const secret = process.env.PREVIEW_SIGNING_SECRET;
  if (!secret) throw new Error("Preview signing is not configured");
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createPreviewToken(jobId: string, now = Date.now()) {
  const expires = now + 14 * 24 * 60 * 60 * 1000;
  const payload = `${jobId}.${expires}`;
  return `${payload}.${signature(payload)}`;
}

export function verifyPreviewToken(jobId: string, token: string, now = Date.now()) {
  const [tokenJobId, expiresText, supplied, extra] = token.split(".");
  if (extra || !process.env.PREVIEW_SIGNING_SECRET || tokenJobId !== jobId || !/^\d{13}$/.test(expiresText || "") || !supplied || Number(expiresText) <= now) return false;
  const expected = signature(`${tokenJobId}.${expiresText}`);
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
