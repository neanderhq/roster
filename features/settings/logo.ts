// Shared by the server and the browser. No server-only imports.

export const LOGO_SIDE = 512;
export const LOGO_BYTES = 600 * 1024;

const PNG = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * Whether these bytes start as a PNG of a size the app shows. The browser draws every logo anew, so
 * this guards against a request made by hand. What follows the header is the reader's business.
 */
export function isLogo(file: Uint8Array): boolean {
  if (file.length < 33 || file.length > LOGO_BYTES || !PNG.every((byte, index) => file[index] === byte)) return false;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(12) !== 0x49484452) return false; // IHDR
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width >= 1 && height >= 1 && width <= LOGO_SIDE && height <= LOGO_SIDE;
}
