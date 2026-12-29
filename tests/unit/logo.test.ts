import { describe, expect, it } from "vitest";
import { isLogo, LOGO_BYTES } from "@/features/settings/logo";

/** The start of a PNG: its mark, then the header with the size. */
function png(width: number, height: number, length = 64): Uint8Array {
  const file = Buffer.alloc(length);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(file);
  file.writeUInt32BE(13, 8);
  file.write("IHDR", 12, "latin1");
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return new Uint8Array(file);
}

describe("isLogo", () => {
  it("takes a PNG up to 512 pixels, whatever comes after its header", () => {
    expect(isLogo(png(512, 512))).toBe(true);
    expect(isLogo(png(1, 300))).toBe(true);
    expect(isLogo(new Uint8Array([...png(64, 64), 10]))).toBe(true);
  });

  it("refuses other sizes, other files and files that are too large", () => {
    expect(isLogo(png(513, 10))).toBe(false);
    expect(isLogo(png(0, 10))).toBe(false);
    expect(isLogo(png(10, 10, LOGO_BYTES + 1))).toBe(false);
    expect(isLogo(new TextEncoder().encode("<svg onload='alert(1)'></svg>".padEnd(64)))).toBe(false);
    expect(isLogo(new Uint8Array([0xff, 0xd8, 0xff, ...new Array(60).fill(0)]))).toBe(false);
    expect(isLogo(new Uint8Array())).toBe(false);
  });
});
