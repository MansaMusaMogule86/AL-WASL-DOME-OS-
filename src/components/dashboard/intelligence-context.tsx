"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

const WIDE_DESKTOP_QUERY = "(min-width: 1536px)";

export interface IntelligenceContextValue {
  /** Whether the viewport is wide desktop (>= 1536px / 2xl) where the panel docks inline. */
  isWideDesktop: boolean;
  /** Whether the inline desktop panel is expanded (used at >= 2xl). */
  desktopOpen: boolean;
  /** Whether the slide-over drawer is open (used below 2xl). */
  drawerOpen: boolean;
  /** Effective open state for the current viewport. */
  isOpen: boolean;
  /** Whether an IntelligencePanel is currently mounted on the active route. */
  hasMountedPanel: boolean;
  /** Toggle open/closed from header or sidebar trigger, remembering focus target. */
  toggle: (triggerEl?: HTMLElement | null) => void;
  /** Explicitly open the assistant (navigates to /app if not currently mounted). */
  open: (triggerEl?: HTMLElement | null) => void;
  /** Close the assistant and restore focus to the last trigger if appropriate. */
  close: (restoreFocus?: boolean) => void;
  /** Called by IntelligencePanel on mount/unmount so triggers know whether to navigate. */
  registerPanel: () => () => void;
}

const IntelligenceContext = createContext<IntelligenceContextValue | null>(null);

export function IntelligenceProvider({ locale, children }: { locale: "en" | "ar"; children: ReactNode }) {
  const router = useRouter();
  const [isWideDesktop, setIsWideDesktop] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mountedCount, setMountedCount] = useState(0);
  const pendingOpenRef = useRef(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia(WIDE_DESKTOP_QUERY);
    const sync = () => {
      setIsWideDesktop(mq.matches);
      if (mq.matches) {
        // Close mobile/laptop drawer if resized up to wide desktop so no backdrop lingers.
        setDrawerOpen(false);
      }
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const registerPanel = useCallback(() => {
    setMountedCount((c) => c + 1);
    if (pendingOpenRef.current) {
      pendingOpenRef.current = false;
      if (typeof window !== "undefined" && window.matchMedia(WIDE_DESKTOP_QUERY).matches) {
        setDesktopOpen(true);
      } else {
        setDrawerOpen(true);
      }
    }
    return () => {
      setMountedCount((c) => Math.max(0, c - 1));
    };
  }, []);

  const hasMountedPanel = mountedCount > 0;
  const isOpen = hasMountedPanel && (isWideDesktop ? desktopOpen : drawerOpen);

  const open = useCallback(
    (triggerEl?: HTMLElement | null) => {
      if (triggerEl) lastTriggerRef.current = triggerEl;
      if (!hasMountedPanel) {
        pendingOpenRef.current = true;
        router.push(`/${locale}/app`);
        return;
      }
      if (isWideDesktop) {
        setDesktopOpen(true);
      } else {
        setDrawerOpen(true);
      }
    },
    [hasMountedPanel, isWideDesktop, locale, router],
  );

  const close = useCallback(
    (restoreFocus = false) => {
      if (isWideDesktop) {
        setDesktopOpen(false);
      } else {
        setDrawerOpen(false);
      }
      if (restoreFocus && lastTriggerRef.current && lastTriggerRef.current.isConnected) {
        const el = lastTriggerRef.current;
        requestAnimationFrame(() => el.focus());
      }
    },
    [isWideDesktop],
  );

  const toggle = useCallback(
    (triggerEl?: HTMLElement | null) => {
      if (triggerEl) lastTriggerRef.current = triggerEl;
      if (!hasMountedPanel) {
        pendingOpenRef.current = true;
        router.push(`/${locale}/app`);
        return;
      }
      if (isWideDesktop) {
        setDesktopOpen((prev) => !prev);
      } else {
        setDrawerOpen((prev) => {
          const next = !prev;
          if (!next && triggerEl) {
            requestAnimationFrame(() => triggerEl.focus());
          }
          return next;
        });
      }
    },
    [hasMountedPanel, isWideDesktop, locale, router],
  );

  const value = useMemo<IntelligenceContextValue>(
    () => ({
      isWideDesktop,
      desktopOpen,
      drawerOpen,
      isOpen,
      hasMountedPanel,
      toggle,
      open,
      close,
      registerPanel,
    }),
    [isWideDesktop, desktopOpen, drawerOpen, isOpen, hasMountedPanel, toggle, open, close, registerPanel],
  );

  return <IntelligenceContext.Provider value={value}>{children}</IntelligenceContext.Provider>;
}

export function useIntelligence(): IntelligenceContextValue {
  const ctx = useContext(IntelligenceContext);
  if (!ctx) {
    throw new Error("useIntelligence must be used inside IntelligenceProvider");
  }
  return ctx;
}
