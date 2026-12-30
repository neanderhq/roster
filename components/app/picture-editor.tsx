"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera, ZoomIn, ZoomOut } from "lucide-react";
import { PersonAvatar, usePicture } from "@/components/app/person-avatar";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { removePictureAction, savePictureAction } from "@/features/pictures/actions";
import { PICTURE_BYTES, PICTURE_SIDE, pictureKind } from "@/features/pictures/picture";
import { reach } from "@/lib/reach";

const UNREADABLE = "This file can't be opened as a picture. Choose a PNG, JPG or WebP file.";
const MAX_FILE = 20 * 1024 * 1024;
const LARGEST_ZOOM = 4;

/** Where the picture lies in the square: how far it is enlarged and its top left corner. */
type Place = { zoom: number; x: number; y: number };
const sizeOf = (picture: HTMLImageElement, zoom: number) => {
  const scale = (PICTURE_SIDE / Math.min(picture.naturalWidth, picture.naturalHeight)) * zoom;
  return [picture.naturalWidth * scale, picture.naturalHeight * scale] as const;
};
/** Never leaves a gap at an edge. */
function fit(picture: HTMLImageElement, { zoom, x, y }: Place): Place {
  const [width, height] = sizeOf(picture, zoom);
  return { zoom, x: Math.min(0, Math.max(PICTURE_SIDE - width, x)), y: Math.min(0, Math.max(PICTURE_SIDE - height, y)) };
}
function centred(picture: HTMLImageElement): Place {
  const [width, height] = sizeOf(picture, 1);
  return { zoom: 1, x: (PICTURE_SIDE - width) / 2, y: (PICTURE_SIDE - height) / 2 };
}

async function read(file: File): Promise<HTMLImageElement | string> {
  if (file.size > MAX_FILE) return "This file is larger than 20 MB. Choose a smaller picture.";
  if (!pictureKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) return UNREADABLE;
  const address = URL.createObjectURL(file);
  try {
    // The browser turns a photo that was stored sideways the right way up.
    const picture = new Image();
    picture.src = address;
    await picture.decode();
    return picture.naturalWidth && picture.naturalHeight ? picture : UNREADABLE;
  } catch {
    return UNREADABLE;
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** The picture drawn anew as a small JPEG. Nothing else from the file is kept. */
function encode(canvas: HTMLCanvasElement): string | null {
  for (const quality of [0.88, 0.75, 0.6]) {
    const address = canvas.toDataURL("image/jpeg", quality);
    const image = address.slice(address.indexOf(",") + 1);
    if (address.startsWith("data:image/jpeg") && image.length * 0.75 <= PICTURE_BYTES) return image;
  }
  return null;
}

/** The large picture of a person. For themself and HR it opens the window that changes it. */
export function ProfilePicture({ id, name, side = 64, mayChange }: { id: string; name: string; side?: number; mayChange: boolean }) {
  const [open, setOpen] = useState(false);
  const has = usePicture(id) !== undefined;
  if (!mayChange) return <PersonAvatar id={id} name={name} side={side} />;
  const label = `${has ? "Change" : "Add"} picture of ${name}`;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" title={has ? "Change picture" : "Add a picture"} className="relative flex-none rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="sr-only">{label}</span>
          <PersonAvatar id={id} name={name} side={side} />
          <span aria-hidden="true" className="absolute -right-1 -bottom-1 grid size-6 place-items-center rounded-full border border-(--edge) bg-background text-muted-foreground">
            <Camera className="size-3.5" />
          </span>
        </button>
      </DialogTrigger>
      {/* Typing into the page behind is not meant by choosing a file here. */}
      <DialogContent
        className="sm:max-w-md"
        onInput={(event) => event.stopPropagation()}
        // Not on "Remove picture", which comes first in the row.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-pick]")?.focus();
        }}
      >
        <PictureForm id={id} name={name} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PictureForm({ id, name, onDone }: { id: string; name: string; onDone: () => void }) {
  const router = useRouter();
  const report = useActionResult();
  const current = usePicture(id);
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grip = useRef<{ x: number; y: number; place: Place } | null>(null);
  const [picked, setPicked] = useState<HTMLImageElement | null>(null);
  const [place, setPlace] = useState<Place>({ zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"open" | "save" | "remove" | null>(null);

  useEffect(() => {
    const pen = canvas.current?.getContext("2d");
    if (!picked || !pen) return;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, PICTURE_SIDE, PICTURE_SIDE);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picked, place.x, place.y, ...sizeOf(picked, place.zoom));
  }, [picked, place]);
  // The buttons trade places, so the focus goes to the picture that can now be moved.
  const before = useRef(picked);
  useEffect(() => {
    if (picked) canvas.current?.focus();
    else if (before.current) pick.current?.focus();
    before.current = picked;
  }, [picked]);

  /** Back to the first step, with the saved picture if there is one. */
  function dropPicked() {
    setPicked(null);
    setError(null);
  }

  async function open(file: File | undefined) {
    if (!file) return;
    setBusy("open");
    setError(null);
    const made = await read(file);
    setBusy(null);
    if (typeof made === "string") return setError(made);
    setPlace(centred(made));
    setPicked(made);
  }

  function zoomBy(step: number) {
    if (!picked) return;
    setPlace((now) => {
      const zoom = Math.min(LARGEST_ZOOM, Math.max(1, now.zoom + step));
      const middle = PICTURE_SIDE / 2;
      // The middle stays in the middle.
      return fit(picked, { zoom, x: middle - ((middle - now.x) * zoom) / now.zoom, y: middle - ((middle - now.y) * zoom) / now.zoom });
    });
  }
  const moveTo = (next: Place) => picked && setPlace(fit(picked, next));
  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[event.key];
    if (step) {
      event.preventDefault();
      moveTo({ ...place, x: place.x + step[0]!, y: place.y + step[1]! });
    } else if (event.key === "+" || event.key === "=") zoomBy(0.25);
    else if (event.key === "-") zoomBy(-0.25);
  }
  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const from = grip.current;
    if (!from) return;
    const scale = PICTURE_SIDE / event.currentTarget.clientWidth;
    moveTo({ ...from.place, x: from.place.x + (event.clientX - from.x) * scale, y: from.place.y + (event.clientY - from.y) * scale });
  }

  async function run(kind: "save" | "remove") {
    const image = kind === "save" ? encode(canvas.current!) : null;
    if (kind === "save" && !image) return setError(UNREADABLE);
    setBusy(kind);
    setError(null);
    const result = image ? await reach(savePictureAction({ personId: id, image })) : await reach(removePictureAction({ personId: id }));
    setBusy(null);
    if (!result.ok) return setError(result.message);
    report<unknown>(result, { success: kind === "save" ? "Picture saved" : "Picture removed" });
    onDone();
    router.refresh();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Profile picture</DialogTitle>
        <DialogDescription id="picture-help">{picked ? "Drag the picture to place it in the circle." : "Everyone who is signed in can see it. PNG, JPG or WebP."}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col items-center gap-3">
        {picked ? (
          <>
            <canvas
              ref={canvas}
              width={PICTURE_SIDE}
              height={PICTURE_SIDE}
              tabIndex={0}
              role="img"
              aria-label={`New picture of ${name}. The arrow keys move it, plus and minus change its size.`}
              className="size-52 cursor-grab touch-none rounded-full border border-(--edge) outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
              onKeyDown={onKeyDown}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                grip.current = { x: event.clientX, y: event.clientY, place };
              }}
              onPointerMove={onPointerMove}
              onPointerUp={() => (grip.current = null)}
              onPointerCancel={() => (grip.current = null)}
            />
            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" variant="outline" size="icon" aria-label="Smaller" title="Smaller" disabled={place.zoom <= 1} onClick={() => zoomBy(-0.25)}><ZoomOut aria-hidden="true" /></Button>
              <Button type="button" variant="outline" size="icon" aria-label="Larger" title="Larger" disabled={place.zoom >= LARGEST_ZOOM} onClick={() => zoomBy(0.25)}><ZoomIn aria-hidden="true" /></Button>
              <Button type="button" variant="outline" disabled={busy !== null} onClick={() => input.current?.click()}><PendingLabel busy={busy === "open"} label="Choose another" pending="Opening…" /></Button>
            </div>
          </>
        ) : (
          <PersonAvatar id={id} name={name} side={208} />
        )}
        {error ? <p role="alert" className="text-center text-sm text-destructive">{error}</p> : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Picture file"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          void open(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <DialogFooter>
        {/* Always the same: afterwards there is no picture. One that was only chosen is dropped, a saved one is removed. */}
        {picked || current ? (
          <Button type="button" variant="ghost" className="text-muted-foreground max-sm:h-11 sm:mr-auto sm:-ml-4" disabled={busy !== null} onClick={() => (current ? void run("remove") : dropPicked())}>
            <PendingLabel busy={busy === "remove"} label="Remove picture" pending="Removing…" />
          </Button>
        ) : null}
        {picked ? (
          <>
            <Button type="button" variant="outline" disabled={busy !== null} onClick={dropPicked}>Cancel</Button>
            <Button type="button" disabled={busy !== null} onClick={() => void run("save")}><PendingLabel busy={busy === "save"} label="Save picture" pending="Saving…" /></Button>
          </>
        ) : (
          <Button ref={pick} data-pick="" type="button" disabled={busy !== null} onClick={() => input.current?.click()}><PendingLabel busy={busy === "open"} label={current ? "Replace" : "Upload picture"} pending="Opening…" /></Button>
        )}
      </DialogFooter>
    </>
  );
}
