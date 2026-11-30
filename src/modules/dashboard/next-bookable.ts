/**
 * The first window the booking engine will actually accept: consecutive available slots, starting no earlier than now,
 * covering at least the resource's minimum duration. (A single free 30-min slot is not bookable when the minimum is
 * 60 minutes, and a slot already in progress would be refused as "in the past".)
 */
export interface SlotLike {
  start: string;
  end: string;
  status: string;
}

export function nextBookableRun<T extends SlotLike>(slots: readonly T[], minMinutes: number, nowMs: number): { first: T; start: string; end: string } | null {
  const need = Math.max(minMinutes, 1) * 60_000;
  for (let i = 0; i < slots.length; i++) {
    const first = slots[i]!;
    if (first.status !== "available" || Date.parse(first.start) < nowMs) continue;
    let end = Date.parse(first.end);
    let j = i;
    while (end - Date.parse(first.start) < need) {
      const next = slots[j + 1];
      if (!next || next.status !== "available" || Date.parse(next.start) !== end) break;
      end = Date.parse(next.end);
      j++;
    }
    if (end - Date.parse(first.start) >= need) return { first, start: first.start, end: new Date(end).toISOString() };
  }
  return null;
}
