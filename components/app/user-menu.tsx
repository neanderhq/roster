"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function UserMenu({ name, email, roleLabel }: { name: string; email: string; roleLabel: string }) {
  return (
    <>
    <form id="sign-out-form" method="post" action="/sign-out" hidden />
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2">
          <span className="max-w-40 truncate">{name}</span>
          <Badge variant="secondary" className="hidden sm:inline-flex">
            {roleLabel}
          </Badge>
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-1 font-normal">
          <span className="font-medium">{name}</span>
          <span className="truncate text-xs text-muted-foreground">{email}</span>
          <Badge variant="secondary" className="mt-1 w-fit">
            {roleLabel}
          </Badge>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">Account (change password)</Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => (document.getElementById("sign-out-form") as HTMLFormElement | null)?.requestSubmit()}
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}
