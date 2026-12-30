"use client";

import { createContext, use, useState, type ReactNode } from "react";
import { avatarInitials, avatarStyle, InitialsAvatar } from "@/components/house/initials-avatar";

const Pictures = createContext<Record<string, string>>({});

/** Who has a picture, from the layout of the app, so every list shows the same one. */
export function PicturesProvider({ pictures, children }: { pictures: Record<string, string>; children: ReactNode }) {
  return <Pictures value={pictures}>{children}</Pictures>;
}

export function usePicture(id?: string | null): string | undefined {
  const version = use(Pictures)[id ?? ""];
  return version ? `/api/avatar/${encodeURIComponent(id!)}?v=${version}` : undefined;
}

/** A person beside their written name: their picture, or the initials in their own color. `side` is the size of a large one in pixels. */
export function PersonAvatar({ id, name, size = "default", side }: { id?: string | null; name?: string | null; size?: "default" | "small" | "tiny"; side?: number }) {
  const picture = usePicture(id);
  const [broken, setBroken] = useState<string>();
  const shown = picture && picture !== broken ? picture : undefined;
  if (!shown && !side) return <InitialsAvatar id={id} name={name} size={size} />;
  return (
    <span data-avatar={size} aria-hidden="true" style={{ ...avatarStyle(id, name), ...(side ? { width: side, height: side, fontSize: side * 0.36 } : {}) }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- served by this app, already at its size */}
      {shown ? <img src={shown} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(shown)} /> : avatarInitials(name)}
    </span>
  );
}
