"use client";

import { createContext, use, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { DiscardQuestion } from "@/components/app/form-sheet";
import { useView } from "@/components/app/view";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PersonEditor } from "./edit-person";

const isProfile = (path: string) => /^\/directory\/[^/]+$/.test(path);

type Drawer = {
  /** Another profile, or the request this one was opened from, comes before it. */
  before: boolean;
  setDirty: (dirty: boolean) => void;
  /** Does it at once, or after asking when something typed would be lost. */
  leave: (then: () => void) => void;
  /** Closes the drawer and loads the page behind anew. */
  finish: () => void;
};
const DrawerContext = createContext<Drawer | null>(null);

/** Null on the profile's own page. */
export const useProfileDrawer = () => use(DrawerContext);

/**
 * Someone's profile over the page it was opened from. It has the address of the profile's own page, so Back,
 * reload and a shared link work. Another person opened from here takes the place of the first.
 */
export function ProfileDrawer({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { covered, page } = useView();
  // The router keeps this slot after moving on, so the address decides whether it shows.
  const here = covered && isProfile(pathname);
  const [closing, setClosing] = useState(false);
  const [trail, setTrail] = useState<string[]>([]);
  if (!here && (closing || trail.length > 0)) {
    setClosing(false);
    setTrail([]);
  }
  if (here && trail.at(-1) !== pathname) setTrail(trail.at(-2) === pathname ? trail.slice(0, -1) : [...trail, pathname]);
  const dirty = useRef(false);
  const refresh = useRef(false);
  const [ask, setAsk] = useState<{ then: () => void } | null>(null);

  /** Back over every profile that was opened on top of the page. */
  function goHome() {
    window.addEventListener(
      "popstate",
      () =>
        setTimeout(() => {
          if (isProfile(location.pathname) && location.pathname !== page.path) goHome();
          else if (refresh.current) router.refresh();
        }),
      { once: true },
    );
    router.back();
  }

  const before = trail.length > 1 || new URLSearchParams(page.search).has("request");
  const drawer = useMemo<Drawer>(
    () => ({
      before,
      setDirty: (next) => {
        dirty.current = next;
      },
      leave: (then) => {
        if (dirty.current) setAsk({ then });
        else then();
      },
      finish: () => {
        refresh.current = true;
        setClosing(true);
      },
    }),
    [before],
  );

  return (
    <DrawerContext value={drawer}>
      <Sheet open={here && !closing} onOpenChange={(next) => (next ? undefined : drawer.leave(() => setClosing(true)))}>
        <SheetContent
          onCloseAutoFocus={(event) => {
            if (closing) goHome();
            else event.preventDefault();
          }}
        >
          {children}
        </SheetContent>
      </Sheet>
      <DiscardQuestion
        open={ask !== null}
        onOpenChange={(open) => (open ? undefined : setAsk(null))}
        onDiscard={() => {
          dirty.current = false;
          setAsk(null);
          ask?.then();
        }}
      />
    </DrawerContext>
  );
}

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} className="-ml-2 flex-none" onClick={onClick}>
      <ArrowLeft aria-hidden="true" />
    </Button>
  );
}

/** One person in the drawer: the profile, or for HR the form that edits it, in the same place. */
export function ProfilePeek({ name, email, picture, status, actions, edit, children }: { name: string; email: string; picture: ReactNode; status?: ReactNode; actions: ReactNode; edit: Omit<ComponentProps<typeof PersonEditor>, "onSaved"> | null; children: ReactNode }) {
  const router = useRouter();
  const { before, setDirty, leave } = useProfileDrawer()!;
  const editing = useSearchParams().get("open") === "edit" && edit !== null;
  // Moving on, or the Back button of the browser, ends the form.
  useEffect(() => () => setDirty(false), [editing, setDirty]);
  // Opened here it is one step back; opened by a link there is nothing before it.
  const pushed = useRef(false);

  function startEdit() {
    pushed.current = true;
    window.history.pushState(null, "", `${location.pathname}?open=edit`);
  }
  function endEdit() {
    setDirty(false);
    if (pushed.current) window.history.back();
    else window.history.replaceState(null, "", location.pathname);
    pushed.current = false;
  }

  if (editing) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" onInput={() => setDirty(true)}>
        <SheetHeader className="flex-row items-center gap-2">
          <Back label={`Back to ${name}`} onClick={() => leave(endEdit)} />
          <div className="min-w-0">
            <SheetTitle>Edit person</SheetTitle>
            <SheetDescription>{name}</SheetDescription>
          </div>
        </SheetHeader>
        <PersonEditor {...edit} onSaved={endEdit} />
      </div>
    );
  }
  return (
    <>
      <SheetHeader className="flex-row items-center gap-4">
        {before ? <Back label="Back" onClick={() => router.back()} /> : null}
        {picture}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <SheetTitle className="text-lg break-words">{name}</SheetTitle>
            {status}
          </div>
          <SheetDescription className="break-words">{email}</SheetDescription>
        </div>
      </SheetHeader>
      <SheetBody className="[&_dl]:grid-cols-2">{children}</SheetBody>
      <SheetFooter>
        {actions}
        {edit ? <Button type="button" onClick={startEdit}>Edit</Button> : null}
      </SheetFooter>
    </>
  );
}
