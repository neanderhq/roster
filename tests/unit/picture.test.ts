import { describe, expect, it } from "vitest";
import { cleanPicture, PICTURE_BYTES, pictureKind } from "@/features/pictures/picture";
import { policies } from "@/lib/authz/policies";
import { jpeg } from "../support/jpeg";

describe("profile pictures", () => {
  it("keeps what draws the picture and nothing else", () => {
    const clean = Buffer.from(cleanPicture(jpeg())!);
    for (const note of ["Exif", "GPS", "a comment", "script"]) expect(clean.includes(note), note).toBe(false);
    expect(clean.subarray(-9).toString("hex")).toBe("01ff0022ffd033ffd9");
    expect(Buffer.from(cleanPicture(clean)!)).toEqual(clean);
  });

  it("refuses other sizes, other files, half a file and a file that is too large", () => {
    expect(cleanPicture(jpeg({ width: 4000 }))).toBeNull();
    expect(cleanPicture(jpeg({ height: 255 }))).toBeNull();
    expect(cleanPicture(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(cleanPicture(Buffer.alloc(0))).toBeNull();
    const whole = jpeg();
    for (let length = 0; length < whole.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2; length += 1) expect(cleanPicture(whole.subarray(0, length)), String(length)).toBeNull();
    expect(cleanPicture(Buffer.concat([whole, Buffer.alloc(PICTURE_BYTES)]))).toBeNull();
  });

  it("goes by the content of a file, not by its name", () => {
    expect(pictureKind(jpeg())).toBe("jpeg");
    expect(pictureKind(Buffer.from("89504e470d0a1a0a00000000", "hex"))).toBe("png");
    expect(pictureKind(Buffer.from("RIFF0000WEBP"))).toBe("webp");
    expect(pictureKind(Buffer.from("GIF89a000000"))).toBeNull();
    expect(pictureKind(Buffer.from("<svg></svg>"))).toBeNull();
  });

  it("is changed by the person and HR, not by the manager", () => {
    const viewer = (userId: string, role: "employee" | "manager" | "hr_admin") => ({ userId, role }) as Parameters<typeof policies.changePicture.check>[0];
    expect(policies.changePicture.check(viewer("ana", "employee"), { personId: "ana" })).toBe(true);
    expect(policies.changePicture.check(viewer("hana", "hr_admin"), { personId: "ana" })).toBe(true);
    expect(policies.changePicture.check(viewer("mia", "manager"), { personId: "ana" })).toBe(false);
    expect(policies.changePicture.check(viewer("ben", "employee"), { personId: "ana" })).toBe(false);
  });
});
