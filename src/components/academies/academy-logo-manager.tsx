"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/primitives";
import { MAX_ACADEMY_LOGO_BYTES } from "@/modules/academies/logo-upload";
import { getDefaultAcademyLogoPath, type AcademyLogoMode } from "@/modules/academies/logos";

export interface AcademyLogoManagerProps {
  academyId: string;
  slug: string;
  name: string;
  color: string | null;
  logoMode: AcademyLogoMode;
  logoStoragePath: string | null;
}

/**
 * Authorized owner/manager logo branding controls:
 * upload, replace, live preview, remove to initials placeholder, and restore default mapped asset.
 * Never alters verification, relationship, or pipeline status.
 */
export function AcademyLogoManager({
  academyId,
  slug,
  name,
  color,
  logoMode: initialMode,
  logoStoragePath: initialPath,
}: AcademyLogoManagerProps) {
  const t = useTranslations("academies");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [logoMode, setLogoMode] = useState<AcademyLogoMode>(initialMode);
  const [logoStoragePath, setLogoStoragePath] = useState<string | null>(initialPath);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const hasDefault = Boolean(getDefaultAcademyLogoPath(slug));

  const clearPreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setMessage(null);
    const file = e.target.files?.[0];
    if (!file) {
      clearPreview();
      return;
    }
    if (!["image/png", "image/webp", "image/svg+xml"].includes(file.type)) {
      clearPreview();
      setError(t("branding.errors.unsupportedType"));
      return;
    }
    if (file.size > MAX_ACADEMY_LOGO_BYTES) {
      clearPreview();
      setError(t("branding.errors.fileTooLarge"));
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("file", selectedFile);
      const res = await fetch(`/api/v1/academies/${encodeURIComponent(academyId)}/logo`, {
        method: "POST",
        body: form,
      });
      const body = (await res.json().catch(() => null)) as {
        data?: { logoMode: AcademyLogoMode; logoStoragePath: string | null };
        detail?: string;
      } | null;
      if (!res.ok || !body?.data) {
        const key = body?.detail;
        if (key === "fileTooLarge" || key === "unsupportedType" || key === "invalidContent" || key === "unsafeSvg") {
          setError(t(`branding.errors.${key}`));
        } else {
          setError(t("branding.errors.uploadFailed"));
        }
        return;
      }
      setLogoMode(body.data.logoMode);
      setLogoStoragePath(body.data.logoStoragePath);
      clearPreview();
      setMessage(t("branding.uploaded"));
      router.refresh();
    } catch {
      setError(t("branding.errors.uploadFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (mode: "none" | "default") => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/academies/${encodeURIComponent(academyId)}/logo?mode=${mode}`, {
        method: "DELETE",
      });
      const body = (await res.json().catch(() => null)) as {
        data?: { logoMode: AcademyLogoMode; logoStoragePath: string | null };
      } | null;
      if (!res.ok || !body?.data) {
        setError(t("branding.errors.updateFailed"));
        return;
      }
      setLogoMode(body.data.logoMode);
      setLogoStoragePath(null);
      clearPreview();
      setMessage(mode === "default" ? t("branding.restored") : t("branding.removed"));
      router.refresh();
    } catch {
      setError(t("branding.errors.updateFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 rounded-panel border bg-surface p-4">
      <div className="grid gap-0.5">
        <h2 className="font-medium">{t("branding.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("branding.hint")}</p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <div className="flex flex-wrap items-center gap-4">
        <AcademyLogo
          academyId={academyId}
          slug={slug}
          name={name}
          color={color}
          logoMode={logoMode}
          logoStoragePath={logoStoragePath}
          previewSrc={previewUrl}
          size="profile"
          alt={t("branding.logoAlt", { name })}
        />

        <div className="grid min-w-0 flex-1 gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id={`logo-upload-${academyId}`}
              type="file"
              accept="image/png,image/webp,image/svg+xml"
              onChange={onFileChange}
              disabled={busy}
              className="sr-only"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {logoMode === "custom" ? t("branding.replace") : t("branding.upload")}
            </Button>

            {selectedFile ? (
              <>
                <Button type="button" variant="brand" size="sm" disabled={busy} onClick={handleUpload}>
                  {t("branding.saveLogo")}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={clearPreview}>
                  {t("actions.cancel")}
                </Button>
              </>
            ) : null}

            {logoMode !== "none" ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => handleReset("none")}>
                {t("branding.remove")}
              </Button>
            ) : null}

            {logoMode !== "default" ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => handleReset("default")}>
                {hasDefault ? t("branding.restoreDefault") : t("branding.restorePlaceholder")}
              </Button>
            ) : null}
          </div>

          {selectedFile ? (
            <p className="text-xs text-muted-foreground">
              {t("branding.previewing", { file: selectedFile.name })}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t("branding.requirements")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
