// Shared by the server and the browser. No server-only imports.

export const PICTURE_SIDE = 256;
export const PICTURE_BYTES = 150 * 1024;

/** Tables, frame, restart interval and scan: what a JPEG needs to be drawn. */
const NEEDED = new Set([0xdb, 0xc4, 0xdd, 0xda, 0xc0, 0xc1, 0xc2]);
const FRAMES = new Set([0xc0, 0xc1, 0xc2]);

/**
 * The same JPEG with only what draws it: no place, camera, comment or anything behind its end. The browser
 * draws every picture anew, so this guards against a request made by hand. Null for anything that is not
 * a JPEG of the size the app shows.
 */
export function cleanPicture(file: Uint8Array): Uint8Array | null {
  if (file.length > PICTURE_BYTES || file[0] !== 0xff || file[1] !== 0xd8) return null;
  const kept: Uint8Array[] = [file.subarray(0, 2)];
  let framed = false;
  let drawn = false;
  let at = 2;
  while (at + 1 < file.length) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) {
      if (!framed || !drawn) return null;
      kept.push(file.subarray(at, at + 2));
      return join(kept);
    }
    if (at + 4 > file.length) return null;
    const end = at + 2 + ((file[at + 2]! << 8) | file[at + 3]!);
    if (end < at + 4 || end > file.length) return null;
    if (FRAMES.has(marker)) {
      if (framed || end < at + 9) return null;
      const height = (file[at + 5]! << 8) | file[at + 6]!;
      const width = (file[at + 7]! << 8) | file[at + 8]!;
      if (height !== PICTURE_SIDE || width !== PICTURE_SIDE) return null;
      framed = true;
    }
    if (NEEDED.has(marker)) kept.push(file.subarray(at, end));
    // Notes of the camera and the program (APP0 to APP15) and comments are left out. Nothing else belongs here.
    else if (!((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) return null;
    at = end;
    if (marker !== 0xda) continue;
    if (!framed) return null;
    const start = at;
    // The drawing itself runs to the next marker. FF 00 and the restart marks are part of it.
    while (at + 1 < file.length && !(file[at] === 0xff && file[at + 1] !== 0 && !(file[at + 1]! >= 0xd0 && file[at + 1]! <= 0xd7))) at += 1;
    kept.push(file.subarray(start, at));
    drawn = true;
  }
  return null;
}

function join(parts: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** What the file really is, whatever it is called. */
export function pictureKind(start: Uint8Array): "png" | "jpeg" | "webp" | null {
  const text = String.fromCharCode(...start.subarray(0, 12));
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (text.startsWith("\xff\xd8\xff")) return "jpeg";
  return text.startsWith("RIFF") && text.slice(8, 12) === "WEBP" ? "webp" : null;
}
