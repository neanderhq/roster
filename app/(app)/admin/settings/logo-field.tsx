"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PendingLabel } from "@/components/house/motion";
import { SettingRow } from "@/components/house/setting-row";
import { PictureButton } from "@/components/app/picture-button";
import { useActionResult } from "@/components/app/use-action-result";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { removeLogoAction, saveLogoAction } from "@/features/settings/actions";
import { LOGO_BYTES, LOGO_SIDE } from "@/features/settings/logo";
import { reach } from "@/lib/reach";

const UNREADABLE = "This file can't be opened as a picture. Choose a PNG, JPG or WebP file.";
const MAX_FILE = 20 * 1024 * 1024;

/**
 * Draws the chosen picture anew as a small PNG. Whatever the browser can show works, whatever the file is
 * called or carries at its end, and nothing else from the file is kept.
 */
async function toLogo(file: File): Promise<Blob | string> {
  if (file.size > MAX_FILE) return "This file is larger than 20 MB. Choose a smaller picture.";
  const address = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = address;
    await picture.decode();
    const { naturalWidth: width, naturalHeight: height } = picture;
    if (!width || !height) return UNREADABLE;
    for (const side of [LOGO_SIDE, 384, 256, 128]) {
      const scale = Math.min(1, side / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const pen = canvas.getContext("2d");
      if (!pen) return UNREADABLE;
      pen.imageSmoothingQuality = "high";
      pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const logo = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
      if (!logo) return UNREADABLE;
      if (logo.size <= LOGO_BYTES) return logo;
    }
    return UNREADABLE;
  } catch {
    return UNREADABLE;
  } finally {
    URL.revokeObjectURL(address);
  }
}

const read = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

export function LogoField({ name, logo }: { name: string; logo: string | null }) {
  const router = useRouter();
  const report = useActionResult();
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  /** The controls trade places, so the focus moves on once the next one is there. */
  const next = useRef<typeof choose | null>(null);
  /** The new logo as a data address, until it is saved. */
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"open" | "save" | "remove" | null>(null);
  /** What was just saved, shown until the page brings the new address. */
  const [settled, setSettled] = useState<{ from: string | null; show: string | null } | null>(null);
  const current = settled && settled.from === logo ? settled.show : logo;
  const shown = picked ?? current;

  useEffect(() => {
    if (busy || !next.current?.current) return;
    next.current.current.focus();
    next.current = null;
  }, [busy, picked]);

  async function open(file: File | undefined) {
    if (!file) return;
    setBusy("open");
    setError(null);
    setPicked(null);
    const made = await toLogo(file);
    if (typeof made === "string") setError(made);
    else setPicked(await read(made));
    next.current = typeof made === "string" ? choose : save;
    setBusy(null);
  }

  async function run(kind: "save" | "remove") {
    const sent = kind === "save" ? picked! : null;
    setBusy(kind);
    setError(null);
    const result = sent ? await reach(saveLogoAction({ image: sent.slice(sent.indexOf(",") + 1) })) : await reach(removeLogoAction({}));
    setBusy(null);
    if (!result.ok) return setError(result.message);
    report<unknown>(result, { success: kind === "save" ? "Logo saved" : "Logo removed" });
    next.current = choose;
    setSettled({ from: logo, show: sent });
    // A picture chosen in the meantime stays.
    setPicked((now) => (now === sent ? null : now));
    router.refresh();
  }

  const menu = current !== null && picked === null;
  const button = (
    <PictureButton
      ref={choose}
      label={current ? "Change logo" : "Add logo"}
      tip={current ? "Change logo" : "Add logo"}
      busy={busy !== null}
      className="rounded-lg"
      onClick={menu ? undefined : () => input.current?.click()}
    >
      <span className="grid size-14 place-items-center overflow-hidden rounded-[inherit] border border-(--edge) bg-muted text-lg font-semibold">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by this app, already at its size
          <img src={shown} alt={picked ? "Preview of the new logo" : "Current logo"} className="size-full bg-white object-contain" />
        ) : (
          <span aria-hidden="true">{(name.trim()[0] ?? "").toUpperCase()}</span>
        )}
      </span>
    </PictureButton>
  );

  return (
    <SettingRow id="logo" label="Logo" help="Shown at the top of the side panel and on the sign-in page. A square PNG, JPG or WebP up to 20 MB works best." error={error ?? undefined}>
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-3 max-md:justify-start">
        {menu ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild disabled={busy !== null}>{button}</DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => input.current?.click()}>Choose another</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void run("remove")}>Remove logo</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : button}
        {/* Left of the picture where the row ends at the right, so the picture keeps its place. */}
        {picked ? (
          <div className="flex flex-wrap gap-2 md:order-first">
            <Button type="button" variant="outline" disabled={busy !== null} onClick={() => {
              next.current = choose;
              setPicked(null);
            }}>Cancel</Button>
            <Button ref={save} type="button" disabled={busy !== null} onClick={() => void run("save")}>
              <PendingLabel busy={busy === "save"} label="Save logo" pending="Saving…" />
            </Button>
          </div>
        ) : null}
        <input
          ref={input}
          type="file"
          accept="image/*"
          aria-label="Logo file"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => {
            void open(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
    </SettingRow>
  );
}
