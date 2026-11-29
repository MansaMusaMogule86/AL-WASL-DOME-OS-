import type { NextRequest } from "next/server";
import { handle, parseJson } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { getPreferences, preferenceSchema, setPreference } from "@/modules/notifications/server/queries";

export async function GET(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => json({ data: await getPreferences(actor) }));
}

/** Mute or unmute one category for the in-app channel. */
export async function PUT(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const parsed = await parseJson(request, preferenceSchema);
    if ("response" in parsed) return parsed.response;
    await setPreference(actor, parsed.data.category, parsed.data.enabled);
    return json({ data: await getPreferences(actor) });
  });
}
