"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { NavSection } from "@/features/nav";
import { Brand } from "./brand";
import { NavLinks } from "./nav-links";

export function MobileMenu({ sections, badges }: { sections: NavSection[]; badges?: Record<string, number> }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden">
          <Menu aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="family-sidebar family-drawer [&>button]:size-11 [&>button]:top-1.5 [&>button]:right-2 [&>button]:grid [&>button]:place-items-center w-64 gap-3 px-2 py-0">
        <SheetTitle className="flex h-14 items-center px-1.5">
          <Brand />
        </SheetTitle>
        <SheetDescription className="sr-only">Site navigation</SheetDescription>
        <NavLinks sections={sections} badges={badges} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
