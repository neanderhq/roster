"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, Users } from "lucide-react";
import { PersonAvatar } from "@/components/app/person-avatar";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { above, buildOrg, findPeople, type OrgPerson } from "@/features/directory/org";
import "./org-chart.css";

const ALONE = 24;
/** The space around the chart inside its box. */
const EDGE = 24;
/** The space before the first card after moving. Less than the gap between cards, so the one before it is out of sight. */
const LEAD = 16;
const reportsLabel = (count: number) => `${count} direct ${count === 1 ? "report" : "reports"}`;

/**
 * Who reports to whom. The top two levels are open; every other team opens on demand. On a wide
 * screen teams stand side by side and can be dragged; on a phone the same tree is an indented list.
 */
export function OrgChart({ people, term, person, departmentId }: { people: OrgPerson[]; term: string; person?: string; departmentId?: string }) {
  const router = useRouter();
  const org = useMemo(() => buildOrg(people), [people]);
  const found = useMemo(() => (term ? findPeople(people, term) : person && org.byId.has(person) ? [person] : []), [org, people, term, person]);
  const marked = useMemo(() => new Set(found), [found]);
  /** With a department chosen: its people, and everyone above them in a quiet style. */
  const inDepartment = useMemo(() => (departmentId ? people.filter((item) => item.departmentId === departmentId).map((item) => item.id) : null), [people, departmentId]);
  const kept = useMemo(() => (inDepartment ? new Set(inDepartment.flatMap((id) => [id, ...above(org, id)])) : null), [org, inDepartment]);
  const quiet = (id: string) => inDepartment !== null && org.byId.get(id)?.departmentId !== departmentId;
  const teamOf = (id: string) => (org.reports.get(id) ?? []).filter((item) => !kept || kept.has(item));

  const paths = () => [...org.tops, ...found.flatMap((id) => above(org, id)), ...(inDepartment ?? []).flatMap((id) => above(org, id))];
  const [open, setOpen] = useState(() => new Set(paths()));
  // A new search or department opens the way to its people. What was open stays open.
  const asked = `${term}|${person ?? ""}|${departmentId ?? ""}`;
  const [answered, setAnswered] = useState(asked);
  if (answered !== asked) {
    setAnswered(asked);
    setOpen(new Set([...open, ...paths()]));
  }

  const tops = org.tops.filter((id) => !kept || kept.has(id));
  const alone = org.alone.filter((id) => !kept || kept.has(id));
  const [allAlone, setAllAlone] = useState(false);
  const shownAlone = allAlone ? alone : alone.filter((id, index) => index < ALONE || marked.has(id));

  const frame = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const first = found[0] ?? tops[0] ?? alone[0] ?? null;
  const visible = (id: string) => org.byId.has(id) && (!kept || kept.has(id)) && above(org, id).every((item) => open.has(item)) && (org.parent.has(id) || org.reports.has(id) || shownAlone.includes(id));
  const current = active && visible(active) ? active : first;
  const item = (id: string) => frame.current?.querySelector<HTMLElement>(`[role="treeitem"][data-id="${CSS.escape(id)}"]`) ?? null;

  // Start with the person looked for in the middle. Otherwise at the left edge, or where the first top fits, with a whole card at the edge.
  useEffect(() => {
    const box = frame.current;
    const card = first ? box?.querySelector<HTMLElement>(`[data-id="${CSS.escape(first)}"] > [data-org-card]`) : null;
    if (!box || !card) return;
    const [outer, inner] = [box.getBoundingClientRect(), card.getBoundingClientRect()];
    if (found.length > 0) {
      box.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
      box.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
      if (box.scrollHeight <= box.clientHeight) card.scrollIntoView({ block: "nearest" });
    } else {
      const from = outer.left - box.scrollLeft + EDGE;
      const hidden = inner.right - from - (outer.width - 2 * EDGE);
      const starts = [...box.querySelectorAll('[data-org-tops] [data-org-card]')].map((other) => other.getBoundingClientRect().left - from).sort((a, b) => a - b);
      box.scrollLeft = hidden > 0 ? (starts.find((left) => left >= hidden) ?? hidden) + EDGE - LEAD : 0;
    }
    // Only when something else is asked for: opening a team must not move the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  // Which sides have more to see. The box, its content and the scroll position can each change that.
  const [more, setMore] = useState({ left: false, right: false });
  const filled = tops.length + alone.length > 0;
  useEffect(() => {
    const box = frame.current;
    if (!box) return;
    const measure = () => {
      const left = box.scrollLeft > EDGE;
      const right = box.scrollWidth - box.clientWidth - box.scrollLeft > EDGE;
      setMore((now) => (now.left === left && now.right === right ? now : { left, right }));
    };
    const size = new ResizeObserver(measure);
    size.observe(box);
    size.observe(box.firstElementChild!);
    box.addEventListener("scroll", measure, { passive: true });
    return () => {
      size.disconnect();
      box.removeEventListener("scroll", measure);
    };
  }, [filled]);
  const aside = (way: 1 | -1) => frame.current?.scrollBy({ left: way * frame.current.clientWidth * 0.7, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

  // Opening a team can move its row. The card that was clicked stays under the pointer.
  const held = useRef<{ id: string; left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const card = held.current && item(held.current.id)?.firstElementChild?.getBoundingClientRect();
    if (card && frame.current) {
      frame.current.scrollLeft += card.left - held.current!.left;
      frame.current.scrollTop += card.top - held.current!.top;
    }
    held.current = null;
  });
  const toggle = (id: string, to = !open.has(id)) => {
    const card = item(id)?.firstElementChild?.getBoundingClientRect();
    if (card) held.current = { id, left: card.left, top: card.top };
    setActive(id);
    setOpen((before) => {
      const next = new Set(before);
      if (to) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const go = (to: HTMLElement | null | undefined) => {
    if (!to) return;
    setActive(to.dataset.id!);
    to.focus({ preventScroll: true });
    to.firstElementChild?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!at || event.altKey || event.ctrlKey || event.metaKey) return;
    const id = at.dataset.id!;
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const index = all.indexOf(at);
    const expanded = at.getAttribute("aria-expanded");
    const keys: Record<string, () => void> = {
      ArrowDown: () => go(all[index + 1]),
      ArrowUp: () => go(all[index - 1]),
      Home: () => go(all[0]),
      End: () => go(all.at(-1)),
      ArrowRight: () => (expanded === "false" ? toggle(id, true) : expanded === "true" ? go(all[index + 1]) : undefined),
      ArrowLeft: () => (expanded === "true" ? toggle(id, false) : go(org.parent.has(id) ? item(org.parent.get(id)!) : null)),
      " ": () => (expanded ? toggle(id) : undefined),
      Enter: () => router.push(`/directory/${id}`, { scroll: false }),
    };
    let action = keys[event.key];
    if (!action && event.key.length === 1) {
      const letter = event.key.toLowerCase();
      action = () => go([...all.slice(index + 1), ...all.slice(0, index)].find((entry) => org.byId.get(entry.dataset.id!)!.name.toLowerCase().startsWith(letter)));
    }
    if (!action) return;
    event.preventDefault();
    action();
  }

  // Dragging the background or a card with a mouse moves the chart. A touch scrolls by itself.
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const moved = useRef(false);
  const pan = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      moved.current = false;
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      drag.current = { x: event.clientX, y: event.clientY, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop, moved: false };
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const from = drag.current;
      if (!from) return;
      const [x, y] = [event.clientX - from.x, event.clientY - from.y];
      if (!from.moved && Math.hypot(x, y) < 5) return;
      if (!from.moved) {
        from.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.dragging = "";
      }
      moved.current = true;
      event.currentTarget.scrollLeft = from.left - x;
      event.currentTarget.scrollTop = from.top - y;
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      drag.current = null;
      delete event.currentTarget.dataset.dragging;
    },
    onPointerCancel: (event: PointerEvent<HTMLDivElement>) => {
      drag.current = null;
      delete event.currentTarget.dataset.dragging;
    },
    onClickCapture: (event: React.MouseEvent) => {
      if (!moved.current) return;
      event.preventDefault();
      event.stopPropagation();
      moved.current = false;
    },
  };

  const node = (id: string, level: number, position: number, size: number) => {
    const entry = org.byId.get(id)!;
    const count = org.reports.get(id)?.length ?? 0;
    const team = teamOf(id);
    const expanded = open.has(id);
    // Beside each other: the teams of someone at the top. People without a team share one column.
    const leads = level === 1 ? team.filter((report) => org.reports.has(report)) : [];
    const rest = level === 1 ? team.filter((report) => !org.reports.has(report)) : team;
    const order = [...leads, ...rest];
    return (
      <div
        key={id}
        role="treeitem"
        data-id={id}
        aria-level={level}
        aria-posinset={position}
        aria-setsize={size}
        aria-selected={marked.has(id)}
        aria-expanded={team.length ? expanded : undefined}
        aria-label={[entry.name, entry.title, entry.department, count ? reportsLabel(count) : null].filter(Boolean).join(", ")}
        tabIndex={id === current ? 0 : -1}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setActive(id);
        }}
      >
        <div data-org-card="" data-quiet={quiet(id) || undefined} data-marked={marked.has(id) || undefined}>
          <PersonAvatar id={id} name={entry.name} size="small" />
          <div className="min-w-0 flex-1">
            <Link href={`/directory/${id}`} scroll={false} prefetch={false} tabIndex={-1} draggable={false} data-org-name="" title={entry.name}>{entry.name}</Link>
            {entry.title ? <p title={entry.title}>{entry.title}</p> : null}
            {entry.department ? <p title={entry.department}>{entry.department}</p> : null}
          </div>
          {team.length ? (
            <button type="button" tabIndex={-1} aria-hidden="true" title={`${expanded ? "Close" : "Open"} ${entry.name}'s team`} data-open={expanded || undefined} onClick={() => toggle(id)}>
              <span className="tabular-nums">{count}</span>
              <ChevronDown />
            </button>
          ) : null}
        </div>
        {team.length && expanded ? (
          <div role="group" data-org-team={leads.length ? "row" : "stack"} data-content-enter="">
            {leads.map((report, index) => node(report, level + 1, index + 1, order.length))}
            {leads.length && rest.length ? (
              <div role="none" data-org-team="stack" data-org-rest="">
                {rest.map((report, index) => node(report, level + 1, leads.length + index + 1, order.length))}
              </div>
            ) : (
              rest.map((report, index) => node(report, level + 1, index + 1, order.length))
            )}
          </div>
        ) : null}
      </div>
    );
  };

  const nobody = term && found.length === 0;
  const total = tops.length + shownAlone.length;
  return (
    <>
      <p role="status" className={term ? "pb-3 text-sm text-muted-foreground" : "sr-only"}>
        {term ? (nobody ? `No one matches “${term}”` : `${found.length} ${found.length === 1 ? "person matches" : "people match"} “${term}”`) : ""}
      </p>
      {total === 0 ? (
        <EmptyState icon={Users} title="No one to show" description="Choose another department or clear the filters." />
      ) : (
        <div data-org-box="" data-left={more.left || undefined} data-right={more.right || undefined}>
        {/* For the mouse; the keyboard moves through the people themselves. */}
        <button type="button" tabIndex={-1} aria-hidden="true" title="More to the left" onClick={() => aside(-1)}><ChevronLeft /></button>
        <button type="button" tabIndex={-1} aria-hidden="true" title="More to the right" onClick={() => aside(1)}><ChevronRight /></button>
        <div ref={frame} data-org-frame="" {...pan}>
          <div role="tree" aria-label="Org chart" onKeyDown={onKeyDown}>
            {tops.length ? <div role="none" data-org-tops="">{tops.map((id, index) => node(id, 1, index + 1, total))}</div> : null}
            {shownAlone.length ? (
              <div role="none" data-org-alone="">
                {tops.length ? <p aria-hidden="true">Without a manager or a team</p> : null}
                {shownAlone.map((id, index) => node(id, 1, tops.length + index + 1, total))}
              </div>
            ) : null}
          </div>
          {shownAlone.length < alone.length ? (
            <div className="px-6 pb-6">
              <Button type="button" variant="outline" onClick={() => setAllAlone(true)}>Show {alone.length - shownAlone.length} more</Button>
            </div>
          ) : null}
        </div>
        </div>
      )}
    </>
  );
}
