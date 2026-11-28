import type { NextRequest } from "next/server";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { listResources } from "@/modules/bookings/server/service";

export async function GET(request: NextRequest) {
  return handle(request, "bookings.read", async ({ actor }) => json({ data: await listResources(actor) }));
}
