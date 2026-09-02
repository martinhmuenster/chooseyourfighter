"use client";

import { PLAYER_TOKEN_HEADER } from "@/lib/api-auth";

export type ApiResult<T> = { ok: true; body: T } | { ok: false; status: number; error: string };

// One fetch wrapper for every client call: JSON in, JSON out, the player
// token as a header when there is one, and a uniform error shape.
export async function api<T>(
  url: string,
  options: { method?: "GET" | "POST" | "DELETE"; body?: unknown; token?: string | null } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers[PLAYER_TOKEN_HEADER] = options.token;
  try {
    const res = await fetch(url, {
      method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: (body as { error?: string }).error ?? `Request failed (${res.status})` };
    }
    return { ok: true, body: body as T };
  } catch {
    return { ok: false, status: 0, error: "Network error" };
  }
}
