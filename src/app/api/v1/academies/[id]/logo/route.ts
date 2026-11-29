import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api/handler";
import { json, problem } from "@/lib/api/problem";
import { asCurrentUser } from "@/lib/auth/actor";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { contentTypeForLogoPath, validateAcademyLogoUpload } from "@/modules/academies/logo-upload";
import { resolveAcademyLogo } from "@/modules/academies/logos";
import { getAcademy } from "@/modules/academies/server/queries";

const BUCKET = "academy-logos";
type Params = { params: Promise<{ id: string }> };

const notFound = () => problem({ status: 404, code: "NOT_FOUND", title: "Academy logo not found." });

/**
 * GET /api/v1/academies/:id/logo — streams a private uploaded logo for an academy (academies.read).
 * Enforces tenant isolation via both app.academies RLS and Supabase Storage RLS.
 */
export async function GET(request: NextRequest, { params }: Params) {
  return handle(request, "academies.read", async ({ actor }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return notFound();
    const data = await getAcademy(actor, id.data);
    if (!data || data.academy.logoMode !== "custom" || !data.academy.logoStoragePath) return notFound();

    const supabase = await createSupabaseServerClient();
    const { data: blob, error } = await supabase.storage.from(BUCKET).download(data.academy.logoStoragePath);
    if (error || !blob) return notFound();

    const contentType = contentTypeForLogoPath(data.academy.logoStoragePath);
    const bytes = await blob.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=3600, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  });
}

/**
 * POST /api/v1/academies/:id/logo — uploads or replaces an academy logo (academies.manage).
 * Validates MIME, size (<= 2 MiB), magic bytes, and rejects unsafe SVGs or executable payloads.
 * Does not alter verification, relationship, or pipeline statuses.
 */
export async function POST(request: NextRequest, { params }: Params) {
  return handle(request, "academies.manage", async ({ actor }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Academy not found." });
    const data = await getAcademy(actor, id.data);
    if (!data) return problem({ status: 404, code: "NOT_FOUND", title: "Academy not found." });

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return problem({ status: 400, code: "INVALID_FORM", title: "Expected multipart/form-data upload." });
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return problem({ status: 422, code: "VALIDATION_FAILED", title: "A logo image file is required." });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validated = validateAcademyLogoUpload({ bytes, mimeType: file.type });
    if (!validated.ok) {
      return problem({
        status: 422,
        code: `LOGO_${validated.error.toUpperCase()}`,
        title: "Invalid academy logo upload.",
        detail: validated.error,
      });
    }

    const orgId = actor.organization.organizationId;
    const storagePath = `${orgId}/${id.data}/${randomUUID()}.${validated.extension}`;
    const supabase = await createSupabaseServerClient();
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, validated.bytes, {
      contentType: validated.contentType,
      upsert: false,
      cacheControl: "3600",
    });
    if (uploadError) {
      return problem({ status: 502, code: "STORAGE_UPLOAD_FAILED", title: "Could not store academy logo." });
    }

    const previousPath = data.academy.logoStoragePath;
    await asCurrentUser(
      actor.claims,
      (tx) =>
        tx.execute(sql`
          update app.academies
             set logo_mode = 'custom', logo_storage_path = ${storagePath}
           where id = ${id.data}::uuid and organization_id = ${orgId}::uuid`),
      "academy logo uploaded",
    );

    if (previousPath && previousPath !== storagePath) {
      await supabase.storage.from(BUCKET).remove([previousPath]).catch(() => {});
    }

    revalidatePath("/en/app/academies", "layout");
    revalidatePath("/ar/app/academies", "layout");

    const logoUrl = resolveAcademyLogo({
      id: id.data,
      slug: data.academy.slug,
      logoMode: "custom",
      logoStoragePath: storagePath,
    });
    return json({ data: { logoMode: "custom", logoStoragePath: storagePath, logoUrl } });
  });
}

/**
 * DELETE /api/v1/academies/:id/logo?mode=none|default — removes custom logo (academies.manage).
 * - mode=none: clears logo and displays initials placeholder.
 * - mode=default: restores default bundled logo for the academy's slug (or placeholder if none).
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  return handle(request, "academies.manage", async ({ actor }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Academy not found." });
    const data = await getAcademy(actor, id.data);
    if (!data) return problem({ status: 404, code: "NOT_FOUND", title: "Academy not found." });

    const modeParam = request.nextUrl.searchParams.get("mode");
    const nextMode = modeParam === "default" ? "default" : "none";
    const orgId = actor.organization.organizationId;
    const previousPath = data.academy.logoStoragePath;

    await asCurrentUser(
      actor.claims,
      (tx) =>
        tx.execute(sql`
          update app.academies
             set logo_mode = ${nextMode}, logo_storage_path = null
           where id = ${id.data}::uuid and organization_id = ${orgId}::uuid`),
      nextMode === "default" ? "academy logo restored to default" : "academy logo removed",
    );

    if (previousPath) {
      const supabase = await createSupabaseServerClient();
      await supabase.storage.from(BUCKET).remove([previousPath]).catch(() => {});
    }

    revalidatePath("/en/app/academies", "layout");
    revalidatePath("/ar/app/academies", "layout");

    const logoUrl = resolveAcademyLogo({
      id: id.data,
      slug: data.academy.slug,
      logoMode: nextMode,
      logoStoragePath: null,
    });
    return json({ data: { logoMode: nextMode, logoStoragePath: null, logoUrl } });
  });
}
