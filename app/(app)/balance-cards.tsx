"use client";

import { useState, type ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

type Card = { id: string; label: string; value: number; detail?: string; large?: boolean };

/** Three balance cards. Each opens the same sheet with every term of the balance and the rows behind it. */
export function BalanceCards({ year, cards, children }: { year: number; cards: Card[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {cards.map((card) => (
          <li key={card.id}>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="flex h-full w-full flex-col gap-1 rounded-xl border bg-card p-6 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <span className="text-sm text-muted-foreground">{card.label}</span>
              <span className={card.large ? "text-4xl font-semibold tabular-nums" : "text-2xl font-semibold tabular-nums"}>{card.value}</span>
              {card.detail ? <span className="text-xs text-muted-foreground">{card.detail}</span> : null}
              <span className="sr-only">Show how this is worked out</span>
            </button>
          </li>
        ))}
      </ul>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="overflow-y-auto p-6 sm:max-w-md">
          <SheetHeader className="p-0">
            <SheetTitle>Your balance for {year}</SheetTitle>
            <SheetDescription>Every number comes from the rows listed under it.</SheetDescription>
          </SheetHeader>
          {children}
        </SheetContent>
      </Sheet>
    </>
  );
}
