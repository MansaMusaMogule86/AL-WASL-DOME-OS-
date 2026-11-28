import { NextResponse } from "next/server";
import { buildOpenApi } from "@/modules/bookings/openapi";

export function GET() {
  return NextResponse.json(buildOpenApi(), { headers: { "cache-control": "public, max-age=300" } });
}
