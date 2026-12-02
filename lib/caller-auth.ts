import { timingSafeEqual } from "node:crypto";

export interface DirectCaller {
  id: string;
  projectIds: string[];
}

function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function bearerToken(value: string | null) {
  return value?.startsWith("Bearer ") ? value.slice(7) : "";
}

export function authorizeDirectCaller(callerId: string, token: string, rawRegistry?: string): DirectCaller | null {
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(callerId) || !token || !rawRegistry || rawRegistry.length > 32_000) return null;
  try {
    const registry = JSON.parse(rawRegistry) as Record<string, { secret?: unknown; projectIds?: unknown }>;
    const entry = registry[callerId];
    if (!entry || typeof entry.secret !== "string" || !equal(token, entry.secret) || !Array.isArray(entry.projectIds)) return null;
    const projectIds = entry.projectIds.filter((value): value is string => typeof value === "string" && value.length > 0);
    return projectIds.length ? { id: callerId, projectIds: [...new Set(projectIds)] } : null;
  } catch {
    return null;
  }
}
