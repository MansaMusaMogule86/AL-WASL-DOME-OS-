import { describe, expect, it } from "vitest";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import {
  canStartTutorial,
  filterAuthorizedSteps,
  getPageTutorial,
  getTutorialById,
  TUTORIAL_REGISTRY,
} from "@/modules/guide/registry";
import { ROLE_GRANTS } from "@/modules/permissions/catalogue";

function getByPath(obj: Record<string, unknown>, keyPath: string): unknown {
  return keyPath.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

describe("Al Wasl Guide tutorial registry", () => {
  it("has unique tutorial IDs and all translation keys exist in en and ar", () => {
    const ids = TUTORIAL_REGISTRY.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const tut of TUTORIAL_REGISTRY) {
      expect(getByPath(en.guide, tut.titleKey), `en.guide.${tut.titleKey}`).toBeTypeOf("string");
      expect(getByPath(ar.guide, tut.titleKey), `ar.guide.${tut.titleKey}`).toBeTypeOf("string");
      expect(getByPath(en.guide, tut.descriptionKey), `en.guide.${tut.descriptionKey}`).toBeTypeOf("string");
      expect(getByPath(ar.guide, tut.descriptionKey), `ar.guide.${tut.descriptionKey}`).toBeTypeOf("string");

      for (const step of tut.steps) {
        expect(getByPath(en.guide, step.titleKey), `en.guide.${step.titleKey}`).toBeTypeOf("string");
        expect(getByPath(ar.guide, step.titleKey), `ar.guide.${step.titleKey}`).toBeTypeOf("string");
        expect(getByPath(en.guide, step.bodyKey), `en.guide.${step.bodyKey}`).toBeTypeOf("string");
        expect(getByPath(ar.guide, step.bodyKey), `ar.guide.${step.bodyKey}`).toBeTypeOf("string");
      }
    }
  });

  it("never allows starting pending roadmap modules", () => {
    const ownerPerms = new Set<string>(ROLE_GRANTS.owner);
    const pending = TUTORIAL_REGISTRY.filter((t) => t.availability === "pending");
    expect(pending.length).toBeGreaterThan(0);
    for (const tut of pending) {
      expect(canStartTutorial(tut, ownerPerms)).toBe(false);
    }
  });

  it("filters unauthorized steps based on role permissions", () => {
    const execFull = getTutorialById("executive-full-walkthrough")!;
    const ownerSteps = filterAuthorizedSteps(execFull, new Set<string>(ROLE_GRANTS.owner));
    const receptionistSteps = filterAuthorizedSteps(execFull, new Set<string>(ROLE_GRANTS.receptionist));
    expect(ownerSteps.some((s) => s.id === "exec-staff")).toBe(true);
    expect(receptionistSteps.some((s) => s.id === "exec-staff")).toBe(false);
  });

  it("resolves context-aware page tutorials", () => {
    const ownerPerms = new Set<string>(ROLE_GRANTS.owner);
    expect(getPageTutorial("/en/app", "en", ownerPerms)?.id).toBe("owner-quick-intro");
    expect(getPageTutorial("/en/app/academies/directory", "en", ownerPerms)?.id).toBe("academy-directory-training");
    expect(getPageTutorial("/en/app/facilities", "en", ownerPerms)?.id).toBe("facilities-status-guide");
    expect(getPageTutorial("/en/app/staff", "en", ownerPerms)?.id).toBe("staff-admin-guide");
  });
});
