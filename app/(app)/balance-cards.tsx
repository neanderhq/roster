"use client";

import { useState, type ReactNode } from "react";
import { CircleCheck, Clock, TreePalm } from "lucide-react";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const ICONS = {
  available: [TreePalm, "work"],
  pending: [Clock, "attention"],
  used: [CircleCheck, "complete"],
} as const;

type Card = { id: keyof typeof ICONS; label: string; value: number; detail?: string };

/** Three balance cards. Each opens the same drawer with every term of the balance and the rows behind it. */
export function BalanceCards({ year, cards, children }: { year: number; cards: Card[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {cards.map((card) => {
          const [Icon, tone] = ICONS[card.id];
          return (
            <li key={card.id}>
              <button
                type="button"
                data-panel=""
                data-stat=""
                onClick={() => setOpen(true)}
                className="flex h-full w-full cursor-pointer flex-col px-6 py-5 text-left transition-colors hover:bg-accent/60"
              >
                <span className="flex w-full items-center justify-between gap-2 text-sm text-muted-foreground">
                  {card.label}
                  <Icon data-widget-icon={tone} aria-hidden="true" size={16} />
                </span>
                <span className="mt-2 text-2xl leading-8 font-semibold tracking-tight tabular-nums">{card.value}</span>
                {card.detail ? <span className="text-xs leading-5 text-muted-foreground">{card.detail}</span> : null}
                <span className="sr-only">Show how this is worked out</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Your balance for {year}</SheetTitle>
            <SheetDescription>Every number comes from the rows listed under it.</SheetDescription>
          </SheetHeader>
          <SheetBody>{children}</SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
