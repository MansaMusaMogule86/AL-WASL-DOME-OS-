import { CheckCheckIcon, CircleIcon, CircleDotIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { NotificationsSync } from "@/components/notifications/notifications-sync";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Alert, Badge, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  isCategory,
  messageKey,
  messageValues,
  NOTIFICATION_CATEGORIES,
  safeLink,
  severityTone,
} from "@/modules/notifications/catalogue";
import { markAllReadAction, markNotificationAction, savePreferencesAction } from "@/modules/notifications/server/actions";
import { countUnread, getPreferences, listNotifications, listQuerySchema } from "@/modules/notifications/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("notifications"))("title") };
}

type Search = { filter?: string; category?: string; before?: string; ok?: string; error?: string };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "dashboard.access");
  const t = await getTranslations("notifications");
  const sp = await searchParams;

  const parsed = listQuerySchema.safeParse({
    filter: sp.filter === "unread" ? "unread" : "all",
    category: isCategory(sp.category) ? sp.category : undefined,
    before: sp.before,
  });
  const q = parsed.success ? parsed.data : listQuerySchema.parse({});
  const [page, unread, prefs] = await Promise.all([listNotifications(actor, q), countUnread(actor), getPreferences(actor)]);

  // Query string that is preserved across actions and pagination (filter + category only).
  const keep = [q.filter === "unread" ? "filter=unread" : "", q.category ? `category=${q.category}` : ""].filter(Boolean).join("&");
  const base = `/${locale}/app/notifications`;
  const tabHref = (f: "all" | "unread") =>
    `${base}?${[f === "unread" ? "filter=unread" : "", q.category ? `category=${q.category}` : ""].filter(Boolean).join("&")}`;
  const error = sp.error && t.has(`errors.${sp.error}`) ? t(`errors.${sp.error}`) : sp.error ? t("errors.generic") : null;
  const ok = sp.ok && t.has(`status.${sp.ok}`) ? t(`status.${sp.ok}`) : null;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <NotificationsSync unread={unread} />
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          unread > 0 ? (
            <form action={markAllReadAction}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="back" value={keep} />
              <Button type="submit" variant="outline" size="sm">
                <CheckCheckIcon aria-hidden />
                {t("markAllRead")}
              </Button>
            </form>
          ) : null
        }
      />

      {error ? <Alert tone="danger" role="alert">{error}</Alert> : null}
      {ok ? <Alert tone="success" role="status">{ok}</Alert> : null}

      <Panel className="grid gap-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3">
          <nav aria-label={t("filters.label")} className="flex items-center gap-1 rounded-control bg-muted p-1">
            {(["all", "unread"] as const).map((f) => (
              <Link
                key={f}
                href={tabHref(f)}
                aria-current={q.filter === f ? "page" : undefined}
                className={cn(
                  "rounded-control px-3 py-1 text-sm",
                  q.filter === f ? "bg-surface-raised font-medium shadow-card" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`filters.${f}`)}
                {f === "unread" && unread > 0 ? <span className="ms-1.5 tabular-nums">({unread})</span> : null}
              </Link>
            ))}
          </nav>
          <form method="get" action={base} className="flex items-center gap-2">
            {q.filter === "unread" ? <input type="hidden" name="filter" value="unread" /> : null}
            <label htmlFor="notif-category" className="text-sm text-muted-foreground">
              {t("filters.category")}
            </label>
            <Select id="notif-category" name="category" defaultValue={q.category ?? ""} className="h-8 w-44">
              <option value="">{t("filters.allCategories")}</option>
              {NOTIFICATION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`categories.${c}`)}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="outline" size="sm">
              {t("filters.apply")}
            </Button>
          </form>
        </div>

        {page.items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title={q.filter === "unread" ? t("emptyUnread") : t("empty")}
              description={q.filter === "unread" ? undefined : t("emptyHint")}
            />
          </div>
        ) : (
          <ul className="divide-y" aria-label={t("unreadCount", { count: unread })}>
            {page.items.map((n) => {
              const values = messageValues(n, locale, { someone: t("someone") });
              const key = messageKey(n.kind);
              const title = t(`kinds.${key}.title`, values);
              const href = safeLink(locale, n.linkPath);
              return (
                <li key={n.id} className={cn("flex flex-wrap items-start gap-3 p-3 sm:flex-nowrap", !n.readAt && "bg-brand/5")}>
                  <span aria-hidden className="mt-0.5 text-muted-foreground">
                    {n.readAt ? <CircleIcon className="size-3.5" /> : <CircleDotIcon className="size-3.5 text-brand" />}
                  </span>
                  <div className="grid min-w-0 flex-1 gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={cn("min-w-0", !n.readAt && "font-semibold")}>
                        {!n.readAt ? <span className="sr-only">{t("unread")}: </span> : null}
                        {title}
                      </p>
                      <Badge tone={severityTone(n.severity)}>{t(`categories.${n.category}`)}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{t(`kinds.${key}.body`, values)}</p>
                    <time dateTime={n.createdAt} className="text-xs text-muted-foreground">
                      {formatDateTime(new Date(n.createdAt), locale)}
                    </time>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {href ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={href}>{t("open")}</Link>
                      </Button>
                    ) : null}
                    <form action={markNotificationAction}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="back" value={keep} />
                      <input type="hidden" name="id" value={n.id} />
                      <input type="hidden" name="read" value={n.readAt ? "0" : "1"} />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="sm"
                        aria-label={n.readAt ? t("markUnreadFor", { title }) : t("markReadFor", { title })}
                      >
                        {n.readAt ? t("markUnread") : t("markRead")}
                      </Button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {page.next || sp.before ? (
          <div className="flex justify-between gap-2 border-t p-3 text-sm">
            {sp.before ? (
              <Link href={`${base}${keep ? `?${keep}` : ""}`} className="underline-offset-4 hover:underline">
                {t("newest")}
              </Link>
            ) : (
              <span />
            )}
            {page.next ? (
              <Link
                href={`${base}?${[keep, `before=${encodeURIComponent(page.next)}`].filter(Boolean).join("&")}`}
                className="underline-offset-4 hover:underline"
              >
                {t("older")}
              </Link>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <Panel className="grid gap-4 p-4" aria-labelledby="notif-prefs-title">
        <div className="grid gap-1">
          <h2 id="notif-prefs-title" className="text-lg font-semibold">
            {t("preferences.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("preferences.intro")}</p>
        </div>
        <form action={savePreferencesAction} className="grid gap-4">
          <input type="hidden" name="locale" value={locale} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("preferences.category")}</th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">{t("preferences.inApp")}</th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">{t("preferences.email")}</th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">{t("preferences.whatsapp")}</th>
                </tr>
              </thead>
              <tbody>
                {NOTIFICATION_CATEGORIES.map((c) => (
                  <tr key={c} className="border-b last:border-b-0">
                    <th scope="row" className="py-2.5 pe-3 text-start font-normal">
                      <span className="block font-medium">{t(`categories.${c}`)}</span>
                      <span className="block text-xs text-muted-foreground">{t(`categoryHints.${c}`)}</span>
                    </th>
                    <td className="px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        name={`pref_${c}`}
                        defaultChecked={prefs[c]}
                        aria-label={t("preferences.receiveFor", { category: t(`categories.${c}`) })}
                        className="size-4 accent-[var(--brand)]"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs text-muted-foreground">{t("preferences.notConnected")}</td>
                    <td className="px-3 py-2.5 text-center text-xs text-muted-foreground">{t("preferences.notConnected")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{t("preferences.channelsNote")}</p>
          <div>
            <Button type="submit">{t("preferences.save")}</Button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
