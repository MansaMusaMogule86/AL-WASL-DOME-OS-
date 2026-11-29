"use client";

import { Command } from "cmdk";
import {
  BabyIcon, BadgePercentIcon, BanknoteIcon, BellIcon, BookUserIcon, BoxesIcon, CalendarDaysIcon, CalendarRangeIcon,
  ChartColumnIcon, ChevronDownIcon, ClipboardListIcon, Clock3Icon, ContactIcon, CreditCardIcon, FileTextIcon, GaugeIcon,
  GiftIcon, GraduationCapIcon, HandshakeIcon, HeartHandshakeIcon, IdCardIcon, InboxIcon, KeyboardIcon, LayersIcon,
  LayoutDashboardIcon, Link2Icon, ListOrderedIcon, LogOutIcon, MedalIcon, MegaphoneIcon, MenuIcon, MessageCircleIcon,
  MonitorIcon, MoonIcon, PackageIcon, PackagePlusIcon, PaletteIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, PartyPopperIcon,
  PercentIcon, PlugIcon, QrCodeIcon, ReceiptIcon, RepeatIcon, ScaleIcon, ScrollTextIcon, SearchIcon, SettingsIcon,
  ShieldCheckIcon, ShieldIcon, ShirtIcon, ShoppingCartIcon, SparklesIcon, SunIcon, TagIcon, TicketCheckIcon, TicketIcon,
  TrendingUpIcon, TrophyIcon, Undo2Icon, UserRoundIcon, UsersIcon, WalletIcon, WorkflowIcon, WrenchIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { GuideHeaderMenu } from "@/components/guide/guide-header-menu";
import { TourProvider } from "@/components/guide/tour-provider";
import { TourWelcomeDialog } from "@/components/guide/tour-welcome-dialog";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import { signOutAction } from "@/modules/authentication/actions";
import type { GuideStatePayload } from "@/modules/guide/types";
import { IntelligenceProvider, useIntelligence } from "./intelligence-context";
import type { LiveNavItem, NavIcon, NavSection } from "./nav";

const ICONS: Record<NavIcon, typeof UsersIcon> = {
  overview: LayoutDashboardIcon, intelligence: SparklesIcon, notifications: BellIcon,
  calendar: CalendarDaysIcon, reservations: ClipboardListIcon, facilities: CalendarRangeIcon, blocks: WrenchIcon,
  recurring: RepeatIcon, bulk: LayersIcon, checkin: QrCodeIcon,
  games: TrophyIcon, tournaments: MedalIcon, leagues: ListOrderedIcon, academies: GraduationCapIcon, events: TicketIcon,
  parties: PartyPopperIcon, teams: ShirtIcon, ticketing: TicketCheckIcon,
  customers: ContactIcon, memberships: IdCardIcon, packages: PackageIcon, loyalty: GiftIcon, credits: WalletIcon,
  guardians: BabyIcon,
  revenue: TrendingUpIcon, invoices: FileTextIcon, payments: CreditCardIcon, refunds: Undo2Icon, pos: ShoppingCartIcon,
  inventory: BoxesIcon, addons: PackagePlusIcon, expenses: ReceiptIcon, reconciliation: ScaleIcon, reports: ChartColumnIcon,
  affiliates: HandshakeIcon, directory: BookUserIcon, rules: PercentIcon, ledger: ScrollTextIcon, payouts: BanknoteIcon,
  referrals: Link2Icon, partners: HeartHandshakeIcon, vouchers: TagIcon,
  inbox: InboxIcon, whatsapp: MessageCircleIcon, campaigns: MegaphoneIcon, promotions: BadgePercentIcon, coupons: TicketIcon,
  automations: WorkflowIcon, retention: HeartHandshakeIcon,
  staff: UsersIcon, roles: ShieldCheckIcon, integrations: PlugIcon, settings: SettingsIcon, security: ShieldIcon,
  audit: ScrollTextIcon, readiness: GaugeIcon,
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

const menuItem =
  "flex h-9 cursor-default items-center gap-2.5 rounded-control px-2.5 text-sm outline-none data-[highlighted]:bg-muted";

export interface AppShellProps {
  locale: "en" | "ar";
  nav: NavSection[];
  permissionList?: string[];
  initialGuideState?: GuideStatePayload;
  academies?: AcademySummary[];
  organizationName: string;
  roleName: string;
  userLabel: string;
  isDemo: boolean;
  children: ReactNode;
}

const FALLBACK_GUIDE_STATE: GuideStatePayload = {
  progress: [],
  preferences: {
    dismissedWelcomeVersion: "1.0",
    narrationEnabled: false,
    narrationRate: 1,
    narrationVoice: null,
    autoAdvanceSeconds: 6,
  },
};

export function AppShell(props: AppShellProps) {
  return (
    <IntelligenceProvider locale={props.locale}>
      <TourProvider
        locale={props.locale}
        permissionList={props.permissionList ?? []}
        initialGuideState={props.initialGuideState ?? FALLBACK_GUIDE_STATE}
      >
        <AppShellInner {...props} />
        <TourWelcomeDialog />
      </TourProvider>
    </IntelligenceProvider>
  );
}

function AppShellInner({ locale, nav, academies = [], organizationName, roleName, userLabel, isDemo, children }: AppShellProps) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const ts = useTranslations("shortcuts");
  const te = useTranslations("executive");
  const intelligence = useIntelligence();
  const pathname = usePathname();
  const router = useRouter();
  const signOutForm = useRef<HTMLFormElement>(null);
  const { setTheme } = useTheme();
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebar, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const liveItems = useMemo(
    () => nav.flatMap((s) => s.items.filter((i): i is LiveNavItem => i.status === "live")),
    [nav],
  );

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
        const item = liveItems.find((i) => i.shortcut === e.key);
        if (item) go(item.path);
        pendingG = 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [liveItems, go, toggleSidebar]);

  // Only the most specific matching item is active (e.g. /app/academies/directory ≠ /app/academies, /app ≠ /app/facilities).
  const activePath = liveItems
    .map((i) => i.path)
    .filter((p) => pathname === `/${locale}${p}` || (p !== "/app" && pathname.startsWith(`/${locale}${p}/`)))
    .sort((x, y) => y.length - x.length)[0];

  const initials = userLabel.slice(0, 2).toUpperCase();

  const navList = (
    <div className="grid gap-2">
      {nav.map((section) => {
        const hasLive = section.items.some((i) => i.status === "live");
        return (
          // Sections with a live module start open; sections with only future modules start closed.
          <details key={section.key} open={hasLive} className={cn("group/section", collapsed && !hasLive && "lg:hidden")}>
            <summary
              className={cn(
                "flex h-7 cursor-pointer list-none items-center gap-2 rounded-control px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-sidebar-muted hover:text-white [&::-webkit-details-marker]:hidden",
                collapsed && "lg:hidden",
              )}
            >
              <span className="flex-1 truncate">{t(`sections.${section.key}`)}</span>
              <ChevronDownIcon className="size-3.5 transition-transform group-open/section:rotate-180" aria-hidden />
            </summary>
            <ul className="mt-0.5 grid gap-0.5">
              {section.items.map((item) => {
                const Icon = ICONS[item.icon];
                const label = t(`items.${item.key}`);
                if (item.status === "planned") {
                  if (item.key === "intelligence") {
                    const aiActive = intelligence.isOpen;
                    return (
                      <li key={item.key}>
                        <button
                          type="button"
                          onClick={(e) => {
                            setMobileOpen(false);
                            intelligence.toggle(e.currentTarget);
                          }}
                          aria-expanded={aiActive}
                          aria-pressed={aiActive}
                          aria-controls="alwasl-intelligence-panel"
                          title={collapsed ? label : undefined}
                          data-testid="sidebar-intelligence-trigger"
                          className={cn(
                            "flex h-9 w-full items-center gap-3 rounded-control px-3 text-[13px] font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-white",
                            collapsed && "lg:justify-center lg:px-0",
                            aiActive && "bg-sidebar-accent text-brand",
                          )}
                        >
                          <Icon className="size-4 shrink-0 text-brand" aria-hidden />
                          <span className={cn("truncate", collapsed && "lg:sr-only")}>{label}</span>
                        </button>
                      </li>
                    );
                  }
                  // Not built: visibly inert, no link, no fake functionality. Readiness details live on /app/readiness.
                  return (
                    <li key={item.key} className={cn(collapsed && "lg:hidden")}>
                      <span
                        aria-disabled="true"
                        title={t("notAvailable")}
                        className="flex h-9 items-center gap-3 rounded-control px-3 text-[13px] text-sidebar-muted/80"
                      >
                        <Icon className="size-4 shrink-0 opacity-60" aria-hidden />
                        <span className="flex-1 truncate">{label}</span>
                        <Clock3Icon className="size-3.5 shrink-0 opacity-60" aria-hidden />
                        <span className="sr-only">({t("notAvailable")})</span>
                      </span>
                    </li>
                  );
                }
                const active = item.path === activePath;
                return (
                  <li key={item.key}>
                    <Link
                      href={`/${locale}${item.path}`}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex h-9 items-center gap-3 rounded-control px-3 text-[13px] font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-white",
                        collapsed && "lg:justify-center lg:px-0",
                        active && "bg-brand text-brand-foreground hover:bg-brand-hover hover:text-brand-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      <span className={cn("truncate", collapsed && "lg:sr-only")}>{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-[var(--z-toast)] focus:rounded-control focus:bg-background focus:px-3 focus:py-2"
      >
        {t("skipToContent")}
      </a>

      {/* Sidebar — black in every theme */}
      <aside
        data-tour="sidebar-nav"
        className={cn(
          "fixed inset-y-0 start-0 z-[var(--z-sidebar)] flex w-[240px] flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:sticky lg:top-0 lg:h-dvh",
          collapsed && "lg:w-[68px]",
          mobileOpen ? "flex" : "hidden lg:flex",
        )}
      >
        <div className={cn("flex h-14 shrink-0 items-center border-b border-sidebar-border px-3.5", collapsed && "lg:justify-center lg:px-2")}>
          <Brand collapsed={collapsed} onDark />
        </div>
        <nav aria-label={t("main")} className="flex-1 overflow-y-auto px-2 py-3 [scrollbar-color:var(--sidebar-accent)_transparent]">
          {navList}
        </nav>
        <div className="shrink-0 border-t border-sidebar-border p-2">
          <button
            type="button"
            onClick={toggleSidebar}
            className={cn(
              "hidden h-9 w-full items-center gap-3 rounded-control px-3 text-[13px] text-sidebar-muted hover:bg-sidebar-accent hover:text-white lg:flex",
              collapsed && "lg:justify-center lg:px-0",
            )}
            aria-label={collapsed ? t("expand") : t("collapse")}
            aria-expanded={!collapsed}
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
          className="fixed inset-0 z-[var(--z-sidebar-backdrop)] bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[var(--z-header)] flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:px-4">
          <button
            type="button"
            className="rounded-control p-2 hover:bg-muted lg:hidden"
            aria-label={t("openMenu")}
            onClick={() => setMobileOpen(true)}
          >
            <MenuIcon className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-control border bg-surface-raised px-3 text-sm text-muted-foreground hover:border-input sm:max-w-md"
          >
            <SearchIcon className="size-4 shrink-0" aria-hidden />
            <span className="flex-1 truncate text-start">{t("commandPalette")}</span>
            <kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[11px] sm:inline" dir="ltr">
              Ctrl K
            </kbd>
          </button>

          <div className="ms-auto flex items-center gap-1 sm:gap-2">
            {isDemo ? (
              <Badge tone="warning" title={t("demoOrg")} className="hidden font-semibold uppercase tracking-wide sm:inline-flex">
                {tc("demo")}
              </Badge>
            ) : null}

            {/* Global Al Wasl Intelligence toggle */}
            <button
              type="button"
              onClick={(e) => intelligence.toggle(e.currentTarget)}
              aria-label={t("items.intelligence")}
              aria-expanded={intelligence.isOpen}
              aria-pressed={intelligence.isOpen}
              aria-controls="alwasl-intelligence-panel"
              title={t("items.intelligence")}
              data-tour="intelligence-button"
              data-testid="header-intelligence-trigger"
              className={cn(
                "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-control border px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:px-2.5",
                intelligence.isOpen
                  ? "border-brand bg-brand text-brand-foreground hover:bg-brand-hover"
                  : "border-border bg-surface-raised text-foreground hover:border-brand/70 hover:bg-muted",
              )}
            >
              <span
                className={cn(
                  "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px]",
                  intelligence.isOpen ? "bg-black/15 text-brand-foreground" : "bg-brand text-brand-foreground",
                )}
              >
                <SparklesIcon className="size-3" aria-hidden />
              </span>
              <span className="hidden whitespace-nowrap lg:inline">{te("ai.shortTitle")}</span>
            </button>

            {/* Al Wasl Guide — Help & Training menu */}
            <GuideHeaderMenu />

            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="hidden rounded-control p-2 text-muted-foreground hover:bg-muted hover:text-foreground md:block"
              aria-label={t("shortcuts")}
            >
              <KeyboardIcon className="size-4" aria-hidden />
            </button>

            {/* Communications inbox: no messaging backend yet (Phase 07) */}
            <DM.Root>
              <DM.Trigger className="hidden rounded-control p-2 text-muted-foreground hover:bg-muted hover:text-foreground sm:block" aria-label={t("items.inbox")}>
                <InboxIcon className="size-4" aria-hidden />
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={8} className="z-[var(--z-popover)] w-72 rounded-panel border bg-popover p-3 text-sm shadow-lg">
                  <p className="font-medium">{t("items.inbox")}</p>
                  <p className="mt-1 text-muted-foreground">{t("notAvailable")}</p>
                </DM.Content>
              </DM.Portal>
            </DM.Root>

            {/* Notifications: no notification backend yet (Phase 07) — the menu says so instead of faking items. */}
            <DM.Root>
              <DM.Trigger className="rounded-control p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t("items.notifications")}>
                <BellIcon className="size-4" aria-hidden />
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={8} className="z-[var(--z-popover)] w-72 rounded-panel border bg-popover p-3 text-sm shadow-lg">
                  <p className="font-medium">{t("items.notifications")}</p>
                  <p className="mt-1 text-muted-foreground">{t("notificationsUnavailable")}</p>
                </DM.Content>
              </DM.Portal>
            </DM.Root>

            <LanguageSwitch className="hidden rounded-control px-2 py-1.5 text-sm font-medium hover:bg-muted sm:block" />
            <ThemeSwitcher className="hidden md:inline-flex" />

            <DM.Root>
              <DM.Trigger className="flex items-center gap-2 rounded-control p-1 hover:bg-muted" aria-label={t("userMenu")}>
                <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-brand text-xs font-bold text-brand-foreground">
                  {initials}
                </span>
                <span className="hidden text-start text-xs leading-tight lg:block">
                  <span className="block max-w-40 truncate font-medium">{userLabel}</span>
                  <span className="block text-muted-foreground">{roleName}</span>
                </span>
                <ChevronDownIcon className="hidden size-3.5 text-muted-foreground lg:block" aria-hidden />
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={8} className="z-[var(--z-popover)] w-64 rounded-panel border bg-popover p-1.5 shadow-lg">
                  <div className="px-2.5 py-2 text-xs">
                    <p className="truncate text-sm font-medium">{userLabel}</p>
                    <p className="text-muted-foreground">
                      {roleName} · {organizationName}
                    </p>
                  </div>
                  <DM.Separator className="my-1 h-px bg-border" />
                  {(
                    [
                      ["profile", UserRoundIcon, "#profile"],
                      ["accountSettings", SettingsIcon, ""],
                      ["appearance", PaletteIcon, "#appearance"],
                      ["securityMfa", ShieldCheckIcon, "#security"],
                    ] as const
                  ).map(([key, Icon, hash]) => (
                    <DM.Item key={key} className={menuItem} onSelect={() => router.push(`/${locale}/app/preferences${hash}`)}>
                      <Icon className="size-4 text-muted-foreground" aria-hidden />
                      {t(key)}
                    </DM.Item>
                  ))}
                  <div className="flex items-center justify-between px-2.5 py-1.5 md:hidden">
                    <span className="text-sm">{t("theme")}</span>
                    <ThemeSwitcher />
                  </div>
                  <div className="px-2.5 py-1.5 sm:hidden">
                    <LanguageSwitch />
                  </div>
                  <DM.Separator className="my-1 h-px bg-border" />
                  <DM.Item className={cn(menuItem, "w-full text-danger")} onSelect={() => signOutForm.current?.requestSubmit()}>
                    <LogOutIcon className="size-4 rtl:-scale-x-100" aria-hidden />
                    {t("signOut")}
                  </DM.Item>
                </DM.Content>
              </DM.Portal>
            </DM.Root>
            {/* Outside the menu: selecting an item closes (unmounts) the menu before a nested form could submit. */}
            <form ref={signOutForm} action={signOutAction} hidden>
              <input type="hidden" name="locale" value={locale} />
            </form>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-3 sm:p-4">
          {children}
        </main>
      </div>

      {/* Command palette */}
      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent title={t("commandPalette")} closeLabel={tc("close")} className="p-0">
          <Command label={t("commandPalette")} className="grid">
            <Command.Input autoFocus placeholder={t("commandPalette")} className="h-11 border-b bg-transparent px-4 text-sm outline-none" />
            <Command.List className="max-h-80 overflow-y-auto p-2">
              <Command.Empty className="p-3 text-sm text-muted-foreground">{t("noResults")}</Command.Empty>
              <Command.Group heading={t("pages")} className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
                {liveItems.map((item) => {
                  const Icon = ICONS[item.icon];
                  return (
                    <Command.Item
                      key={item.key}
                      value={`${t(`items.${item.key}`)} ${item.key}`}
                      onSelect={() => {
                        setPaletteOpen(false);
                        go(item.path);
                      }}
                      className="flex h-9 cursor-default items-center gap-2 rounded-control px-2 text-sm text-foreground data-[selected=true]:bg-muted"
                    >
                      <Icon className="size-4" aria-hidden />
                      {t(`items.${item.key}`)}
                    </Command.Item>
                  );
                })}
              </Command.Group>
              {academies.length > 0 ? (
                <Command.Group heading={t("sections.academies")} className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
                  {academies.map((a) => {
                    const displayName = locale === "ar" && a.nameAr ? a.nameAr : a.nameEn;
                    return (
                      <Command.Item
                        key={a.id}
                        value={`${a.nameEn} ${a.nameAr ?? ""} ${a.slug}`}
                        onSelect={() => {
                          setPaletteOpen(false);
                          go(`/app/academies/${a.id}`);
                        }}
                        className="flex h-11 cursor-default items-center gap-2.5 rounded-control px-2 text-sm text-foreground data-[selected=true]:bg-muted"
                      >
                        <AcademyLogo
                          academyId={a.id}
                          slug={a.slug}
                          name={displayName}
                          color={a.color}
                          logoMode={a.logoMode}
                          logoStoragePath={a.logoStoragePath}
                          size="dropdown"
                        />
                        <span className="truncate">{displayName}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ) : null}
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
