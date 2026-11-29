"use client";

import { useEffect } from "react";

export const NOTIFICATIONS_EVENT = "alwasl:notifications-changed";

/**
 * Rendered by the notifications page with the server's unread count, so the header bell updates immediately after a
 * server action (mark read, mark all read) instead of waiting for its next poll.
 */
export function NotificationsSync({ unread }: { unread: number }) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_EVENT, { detail: { unread } }));
  }, [unread]);
  return null;
}
