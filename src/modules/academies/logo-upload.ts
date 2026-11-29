/**
 * Strict server-side validation for uploaded academy logos.
 * Validates size, MIME allow-list, magic bytes, and rejects executable payloads or unsafe SVG content.
 */

export const MAX_ACADEMY_LOGO_BYTES = 2 * 1024 * 1024; // 2 MiB

export const ALLOWED_LOGO_MIME_TYPES = ["image/png", "image/webp", "image/svg+xml"] as const;
export type AllowedLogoMimeType = (typeof ALLOWED_LOGO_MIME_TYPES)[number];
export type AllowedLogoExtension = "png" | "webp" | "svg";

export type LogoValidationError = "empty" | "fileTooLarge" | "unsupportedType" | "invalidContent" | "unsafeSvg";

export type LogoValidationResult =
  | {
      ok: true;
      contentType: AllowedLogoMimeType;
      extension: AllowedLogoExtension;
      bytes: Uint8Array;
    }
  | {
      ok: false;
      error: LogoValidationError;
    };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_MAGIC.length) return false;
  return PNG_MAGIC.every((b, i) => bytes[i] === b);
}

function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // RIFF....WEBP
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

const UNSAFE_SVG_PATTERNS: readonly RegExp[] = [
  /<!doctype\b/i,
  /<!entity\b/i,
  /<\s*script\b/i,
  /<\s*foreignobject\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*applet\b/i,
  /<\s*meta\b/i,
  /<\s*link\b/i,
  /<\s*base\b/i,
  /<\s*animate[^>]*\bon/i,
  /<\s*set\b[^>]*attributeName\s*=\s*["']?href/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /@import\b/i,
  /expression\s*\(/i,
  /\b(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i,
  /\burl\s*\(\s*["']?\s*(?:https?:|\/\/|javascript:|data:)/i,
];

function validateSvgBytes(bytes: Uint8Array): { ok: true; bytes: Uint8Array } | { ok: false; error: LogoValidationError } {
  // Reject NUL bytes or binary executable signatures
  for (let i = 0; i < Math.min(bytes.length, 4096); i++) {
    if (bytes[i] === 0x00) return { ok: false, error: "invalidContent" };
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trim();
  if (!text.includes("<svg") || !text.includes("</svg>")) {
    return { ok: false, error: "invalidContent" };
  }
  // Ensure document begins with optional XML declaration / comments followed by <svg
  const strippedLead = text
    .replace(/^\uFEFF/, "")
    .replace(/^<\?xml[\s\S]*?\?>\s*/i, "")
    .replace(/^(?:<!--[\s\S]*?-->\s*)+/, "");
  if (!/^<svg\b/i.test(strippedLead)) {
    return { ok: false, error: "invalidContent" };
  }
  for (const pattern of UNSAFE_SVG_PATTERNS) {
    if (pattern.test(text)) {
      return { ok: false, error: "unsafeSvg" };
    }
  }
  return { ok: true, bytes };
}

export function validateAcademyLogoUpload(input: {
  bytes: Uint8Array;
  mimeType: string;
}): LogoValidationResult {
  const { bytes, mimeType } = input;
  if (bytes.byteLength === 0) return { ok: false, error: "empty" };
  if (bytes.byteLength > MAX_ACADEMY_LOGO_BYTES) return { ok: false, error: "fileTooLarge" };

  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!(ALLOWED_LOGO_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
    return { ok: false, error: "unsupportedType" };
  }

  if (normalizedMime === "image/png") {
    if (!isPng(bytes)) return { ok: false, error: "invalidContent" };
    return { ok: true, contentType: "image/png", extension: "png", bytes };
  }

  if (normalizedMime === "image/webp") {
    if (!isWebp(bytes)) return { ok: false, error: "invalidContent" };
    return { ok: true, contentType: "image/webp", extension: "webp", bytes };
  }

  const svg = validateSvgBytes(bytes);
  if (!svg.ok) return svg;
  return { ok: true, contentType: "image/svg+xml", extension: "svg", bytes: svg.bytes };
}

export function contentTypeForLogoPath(storagePath: string): AllowedLogoMimeType {
  if (storagePath.endsWith(".webp")) return "image/webp";
  if (storagePath.endsWith(".svg")) return "image/svg+xml";
  return "image/png";
}
