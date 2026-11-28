"use client";

import { Command } from "cmdk";
import {
  KeyboardIcon,
  CalendarRangeIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  ScrollTextIcon,
  SearchIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/modules/authentication/actions";
import type { NavIcon, NavItem } from "./nav";

const ICONS: Record<NavIcon, typeof UsersIcon> = {
  overview: LayoutDashboardIcon,
  facilities: CalendarRangeIcon,
  staff: UsersIcon,
  audit: ScrollTextIcon,
};

const SIDEBAR_KEY = "alwasl.sidebar.collapsed";
const SIDEBAR_EVENT = "alwasl:sidebar";

/** Collapsed state persisted in localStorage, read hydration-safely. */
function subscribeSidebar(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(SIDEBAR_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(SIDEBAR_EVENT, cb);
  };
}
function readSidebar() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function isTypingTarget(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

export interface AppShellProps {
  locale: "en" | "ar";
  nav: NavItem[];
  organizationName: string;
  roleName: string;
  userLabel: string;
  isDemo: boolean;
  children: ReactNode;
}

export function AppShell({ locale, nav, organizationName, roleName, userLabel, isDemo, children }: AppShellProps) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const ts = useTranslations("shortcuts");
  const pathname = usePathname();
  const router = useRouter();
  const { setTheme } = useTheme();
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebar, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const toggleSidebar = useCallback(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, readSidebar() ? "0" : "1");
    } catch {
      /* storage unavailable: state simply does not persist */
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }, []);

  const go = useCallback((path: string) => router.push(`/${locale}${path}`), [router, locale]);

  // Global shortcuts: ⌘/Ctrl+K palette, ? help, [ sidebar, g+<key> navigation.
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "?") return setHelpOpen(true);
      if (e.key === "[") return toggleSidebar();
      if (e.key === "g") {
        pendingG = Date.now();
        return;
      }
      if (Date.now() - pendingG < 1200) {
        const item = nav.find((i) => i.shortcut === e.key);
        if (item) go(item.path);
        pendingG = 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav, go, toggleSidebar]);

  const isActive = (path: string) =>
    path === "/app" ? pathname === `/${locale}/app` : pathname.startsWith(`/${locale}${path}`);

  const navList = (
    <ul className="grid gap-0.5">
      {nav.map((item) => {
        const Icon = ICONS[item.icon];
        const active = isActive(item.path);
        return (
          <li key={item.key}>
            <Link
              href={`/${locale}${item.path}`}
              aria-current={active ? "page" : undefined}
              title={collapsed ? t(item.key) : undefined}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex h-9 items-center gap-3 rounded-control px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                active && "bg-muted text-foreground shadow-[inset_3px_0_0_var(--brand)] rtl:shadow-[inset_-3px_0_0_var(--brand)]",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className={cn(collapsed && "lg:sr-only")}>{t(item.key)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-background focus:px-3 focus:py-2"
      >
        {t("skipToContent")}
      </a>

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 start-0 z-40 flex w-60 flex-col border-e bg-surface transition-[width] lg:static",
          collapsed && "lg:w-14",
          mobileOpen ? "flex" : "hidden lg:flex",
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b px-3">
          <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-brand" />
          <span className={cn("truncate text-sm font-semibold", collapsed && "lg:sr-only")}>{organizationName}</span>
        </div>
        <nav aria-label={t("main")} className="flex-1 overflow-y-auto p-2">
          {navList}
        </nav>
        <div className="border-t p-2">
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden h-9 w-full items-center gap-3 rounded-control px-2.5 text-sm text-muted-foreground hover:bg-muted lg:flex"
            aria-label={collapsed ? t("expand") : t("collapse")}
          >
            {collapsed ? (
              <PanelLeftOpenIcon className="size-4 rtl:-scale-x-100" aria-hidden />
            ) : (
              <PanelLeftCloseIcon className="size-4 rtl:-scale-x-100" aria-hidden />
            )}
            <span className={cn(collapsed && "lg:sr-only")}>{collapsed ? t("expand") : t("collapse")}</span>
          </button>
        </div>
      </aside>
      {mobileOpen ? (
        <button
          type="button"
          aria-label={tc("close")}
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur-none">
          <button
            type="button"
            className="rounded-control p-2 hover:bg-muted lg:hidden"
            aria-label={t("openMenu")}
            onClick={() => setMobileOpen(true)}
          >
            <MenuIcon className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 w-full max-w-sm items-center gap-2 rounded-control border px-3 text-sm text-muted-foreground hover:bg-muted"
          >
            <SearchIcon className="size-4" aria-hidden />
            <span className="flex-1 text-start">{t("commandPalette")}</span>
            <kbd className="hidden rounded border px-1.5 font-mono text-[11px] sm:inline" dir="ltr">
              Ctrl K
            </kbd>
          </button>
          <div className="ms-auto flex items-center gap-3">
            {isDemo ? (
              <Badge tone="warning" title={t("demoOrg")}>
                {tc("demo")}
              </Badge>
            ) : null}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="hidden rounded-control p-2 hover:bg-muted sm:block"
              aria-label={t("shortcuts")}
            >
              <KeyboardIcon className="size-4" aria-hidden />
            </button>
            <LanguageSwitch />
            <div className="hidden text-end text-xs leading-tight sm:block">
              <div className="font-medium">{userLabel}</div>
              <div className="text-muted-foreground">{roleName}</div>
            </div>
            <form action={signOutAction}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className="rounded-control p-2 hover:bg-muted" aria-label={t("signOut")}>
                <LogOutIcon className="size-4 rtl:-scale-x-100" aria-hidden />
              </button>
            </form>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {/* Command palette */}
      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent title={t("commandPalette")} closeLabel={tc("close")} className="p-0">
          <Command label={t("commandPalette")} className="grid">
            <Command.Input
              autoFocus
              placeholder={t("commandPalette")}
              className="h-11 border-b bg-transparent px-4 text-sm outline-none"
            />
            <Command.List className="max-h-80 overflow-y-auto p-2">
              <Command.Empty className="p-3 text-sm text-muted-foreground">{t("noResults")}</Command.Empty>
              <Command.Group heading={t("pages")} className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
                {nav.map((item) => {
                  const Icon = ICONS[item.icon];
                  return (
                    <Command.Item
                      key={item.key}
                      value={`${t(item.key)} ${item.key}`}
                      onSelect={() => {
                        setPaletteOpen(false);
                        go(item.path);
                      }}
                      className="flex h-9 cursor-default items-center gap-2 rounded-control px-2 text-sm text-foreground data-[selected=true]:bg-muted"
                    >
                      <Icon className="size-4" aria-hidden />
                      {t(item.key)}
                    </Command.Item>
                  );
                })}
              </Command.Group>
              <Command.Group heading={t("preferences")} className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
                {(
                  [
                    ["light", SunIcon],
                    ["dark", MoonIcon],
                    ["system", MonitorIcon],
                  ] as const
                ).map(([mode, Icon]) => (
                  <Command.Item
                    key={mode}
                    value={`${t("theme")} ${t(mode)}`}
                    onSelect={() => {
                      setTheme(mode);
                      setPaletteOpen(false);
                    }}
                    className="flex h-9 cursor-default items-center gap-2 rounded-control px-2 text-sm text-foreground data-[selected=true]:bg-muted"
                  >
                    <Icon className="size-4" aria-hidden />
                    {t("theme")}: {t(mode)}
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command>
        </DialogContent>
      </Dialog>

      {/* Shortcut help */}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent title={ts("title")} closeLabel={tc("close")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {[
              ["Ctrl / ⌘ K", ts("palette")],
              ["g o", ts("overview")],
              ["g f", ts("facilities")],
              ["g s", ts("staff")],
              ["g a", ts("audit")],
              ["[", ts("sidebar")],
              ["?", ts("help")],
            ].map(([keys, label]) => (
              <div key={keys} className="contents">
                <dt>
                  <kbd dir="ltr" className="rounded border px-1.5 font-mono text-xs">
                    {keys}
                  </kbd>
                </dt>
                <dd className="text-muted-foreground">{label}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
