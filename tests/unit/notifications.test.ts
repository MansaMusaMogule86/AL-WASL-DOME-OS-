import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import { PERMISSIONS } from "@/modules/permissions/catalogue";
import {
  messageKey,
  messageValues,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_KINDS,
  safeLink,
} from "@/modules/notifications/catalogue";

const sqlText = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261129001400_notifications.sql"), "utf8");

describe("notification catalogue", () => {
  it("every kind the database emits is known to the app (and vice versa)", () => {
    const literal = [...sqlText.matchAll(/'((?:booking|series|contract|staff)\.[a-z_]+)'/g)].map((m) => m[1]!)
      .filter((k) => !(PERMISSIONS as readonly string[]).includes(k)); // e.g. 'staff.manage' is a permission, not a kind
    // 'contract.' || v_to produces these three dynamically:
    const dynamic = ["contract.suspended", "contract.ended", "contract.terminated"];
    const emitted = [...new Set([...literal, ...dynamic])].sort();
    expect(emitted).toEqual([...NOTIFICATION_KINDS].sort());
  });

  it("every category in the SQL check constraint is known to the app", () => {
    const m = /category\s+text not null check \(category in \(([^)]+)\)\)/.exec(sqlText);
    const cats = m![1]!.split(",").map((s) => s.trim().replace(/'/g, "")).sort();
    expect(cats).toEqual([...NOTIFICATION_CATEGORIES].sort());
  });

  it("every kind and category has English and Arabic text", () => {
    for (const msgs of [en, ar]) {
      const kinds = msgs.notifications.kinds as Record<string, { title: string; body: string }>;
      for (const k of [...NOTIFICATION_KINDS, "unknown"]) {
        const key = messageKey(k);
        expect(kinds[key]?.title, `${key}.title`).toBeTruthy();
        expect(kinds[key]?.body, `${key}.body`).toBeTruthy();
      }
      for (const c of NOTIFICATION_CATEGORIES) {
        expect((msgs.notifications.categories as Record<string, string>)[c]).toBeTruthy();
      }
    }
  });

  it("unknown kinds fall back to a generic message", () => {
    expect(messageKey("booking.confirmed")).toBe("booking_confirmed");
    expect(messageKey("payments.refunded")).toBe("unknown");
  });
});

describe("messageValues", () => {
  const n = {
    params: {
      reference: "BK-261201-ABCDE", resourceEn: "Pitch 1", resourceAr: "ملعب 1",
      start: "2026-12-01T14:00:00.000Z", weekday: 2, time: "19:00", from: "2026-12-01", to: "2026-12-29",
      roleEn: "Manager", roleAr: "مدير",
    },
  };

  it("picks the reader's language and formats time in Asia/Dubai", () => {
    const v = messageValues(n, "en");
    expect(v.resource).toBe("Pitch 1");
    expect(v.start).toContain("6:00"); // 14:00 UTC = 18:00 Dubai
    expect(v.start).toMatch(/PM|pm/);
    expect(v.weekday).toBe("Tuesday");
    expect(v.role).toBe("Manager");
    const a = messageValues(n, "ar");
    expect(a.resource).toBe("ملعب 1");
    expect(a.role).toBe("مدير");
    expect(a.weekday).toBe("الثلاثاء");
  });

  it("falls back instead of rendering raw placeholders", () => {
    const v = messageValues({ params: { resourceEn: "Pitch 1" } }, "ar", { someone: "أحد الموظفين" });
    expect(v.resource).toBe("Pitch 1"); // no Arabic name → English
    expect(v.reason).toBe("—");
    expect(v.start).toBe("—");
    expect(v.name).toBe("أحد الموظفين");
    expect(messageValues({ params: { start: "not a date", weekday: 9, from: "x" } }, "en").start).toBe("—");
  });
});

describe("safeLink", () => {
  it("only follows in-app paths", () => {
    expect(safeLink("ar", "/app/reservations/1b4e28ba-2fa1-11d2-883f-0016d3cca427")).toBe("/ar/app/reservations/1b4e28ba-2fa1-11d2-883f-0016d3cca427");
    expect(safeLink("en", "/app")).toBe("/en/app");
    for (const bad of ["https://evil.example/app", "//evil.example", "/app/../../x", "javascript:alert(1)", "/settings", null]) {
      expect(safeLink("en", bad)).toBeNull();
    }
  });
});
