"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function UserMenu({ name, email, roleLabel }: { name: string; email: string; roleLabel: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  return (
    <>
    <form id="sign-out-form" method="post" action="/sign-out" hidden />
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" data-ui="account" aria-label={`${initials} Account menu for ${name}`}>
          <span aria-hidden="true" data-ui="avatar">{initials}</span>
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={16} className="family-menu">
        <DropdownMenuLabel className="flex flex-col gap-1 font-normal">
          <strong data-account-name>{name}</strong>
          <small data-account-email>{email}</small>
          <Badge variant="secondary" className="mt-1 w-fit">
            {roleLabel}
          </Badge>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">Account (change password)</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => (document.getElementById("sign-out-form") as HTMLFormElement | null)?.requestSubmit()}
        >
          <LogOut size={16} aria-hidden="true" /><span>Sign out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}
