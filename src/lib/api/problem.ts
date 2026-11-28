/** RFC 9457 problem+json responses for /api/v1 (docs/API_CONTRACTS.md). */
import { NextResponse } from "next/server";

export interface ProblemInit {
  status: number;
  code: string;
  title: string;
  detail?: string;
  requestId?: string;
  errors?: { path: string; message: string }[];
  headers?: Record<string, string>;
}

export function problem(p: ProblemInit): NextResponse {
  return NextResponse.json(
    {
      type: `about:blank#${p.code}`,
      title: p.title,
      status: p.status,
      code: p.code,
      ...(p.detail ? { detail: p.detail } : {}),
      ...(p.errors ? { errors: p.errors } : {}),
      ...(p.requestId ? { traceId: p.requestId } : {}),
    },
    {
      status: p.status,
      headers: { "content-type": "application/problem+json", "cache-control": "no-store", ...p.headers },
    },
  );
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
}

/** bigint-safe JSON: money is serialised as strings (docs/API_CONTRACTS.md). */
export function toJsonSafe<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}
