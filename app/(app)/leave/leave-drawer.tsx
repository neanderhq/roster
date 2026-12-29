"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FormSheet } from "@/components/app/form-sheet";
import { LeaveForm } from "./leave-form";

export function LeaveDrawer({ today, holidays }: { today: string; holidays: string[] }) {
  // The router keeps this slot after moving on, so the address decides whether it shows.
  return usePathname() === "/leave/new" ? <Drawer today={today} holidays={holidays} /> : null;
}

function Drawer({ today, holidays }: { today: string; holidays: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  return (
    <FormSheet small open={open} onClose={() => setOpen(false)} onClosed={() => router.back()} title="Request leave" description="Weekends and company holidays are not counted.">
      {(close) => <LeaveForm today={today} holidays={holidays} drawer={{ close }} />}
    </FormSheet>
  );
}
