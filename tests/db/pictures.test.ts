import { describe, expect, it } from "vitest";
import { loadPicture, loadPictures, removePicture, savePicture } from "../../features/pictures/service";
import { jpeg } from "../support/jpeg";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "./auth/helpers";

setupAuthDatabase("roster_pictures");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const id = seedUserId("ana");
const image = (mark = 1) => jpeg({ mark }).toString("base64");
const actions = async () => (await state.database.client.query("SELECT action FROM audit_log WHERE action LIKE 'staff.picture%' ORDER BY id")).rows.map((row) => row.action);

describe("profile pictures", () => {
  it("are changed by the person and HR, and each change is in the audit log without the picture", async () => {
    const { version } = await savePicture(ana, { personId: id, image: image() });
    await savePicture(ana, { personId: id, image: image() });
    expect(await loadPictures(ben)).toEqual({ [id]: version });
    const stored = await loadPicture(ben, id);
    expect(stored!.version).toBe(version);
    expect(stored!.image.includes("GPS")).toBe(false);

    const second = await savePicture(hana, { personId: id, image: image(2) });
    expect(second.version).not.toBe(version);
    await removePicture(ana, id);
    await removePicture(ana, id);
    expect(await loadPicture(ben, id)).toBeNull();
    expect(await actions()).toEqual(["staff.picture_saved", "staff.picture_saved", "staff.picture_removed"]);
    const { rows } = await state.database.client.query("SELECT max(length(coalesce(before::text, '') || coalesce(after::text, '')))::int AS n FROM audit_log WHERE action LIKE 'staff.picture%'");
    expect(rows[0].n).toBeLessThan(100);
  });

  it("are refused from the manager, from colleagues, for nobody and for a file that is not one", async () => {
    for (const viewer of [mia, ben]) {
      await expect(savePicture(viewer, { personId: id, image: image() })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(removePicture(viewer, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    await expect(savePicture(hana, { personId: "nobody", image: image() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(savePicture(ana, { personId: id, image: Buffer.from("<svg></svg>").toString("base64") })).rejects.toMatchObject({ code: "INVALID" });
    expect(await loadPictures(hana)).toEqual({});
  });

  it("follow the record: someone who left is shown to HR only", async () => {
    await savePicture(ana, { personId: id, image: image() });
    await state.database.client.query("UPDATE staff SET status = 'deactivated', deactivated_at = now() WHERE user_id = $1", [id]);
    expect(await loadPictures(ben)).toEqual({});
    expect(await loadPicture(ben, id)).toBeNull();
    expect(Object.keys(await loadPictures(hana))).toEqual([id]);
    expect(await loadPicture(hana, id)).not.toBeNull();
  });
});
