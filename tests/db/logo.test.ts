import { describe, expect, it } from "vitest";
import { GET } from "../../app/api/logo/route";
import { removeLogo, saveLogo } from "../../features/settings/service";
import { setupAuthDatabase, state, viewerFor } from "./auth/helpers";

setupAuthDatabase("roster_logo");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const load = (version = "") => GET(new Request(`http://localhost:3000/api/logo${version && `?v=${version}`}`));
const actions = async () => (await state.database.client.query("SELECT action FROM audit_log WHERE action LIKE 'settings.logo%' ORDER BY id")).rows.map((row) => row.action);

describe("the company logo", () => {
  it("is saved, served and removed by HR, and each change is in the audit log", async () => {
    expect((await load()).status).toBe(404);
    const { version } = await saveLogo(hana, PNG);
    const served = await load(version);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await served.arrayBuffer()).toString("base64")).toBe(PNG);
    expect((await load("old")).headers.get("cache-control")).toBe("no-cache");

    await saveLogo(hana, PNG);
    await removeLogo(hana);
    await removeLogo(hana);
    expect((await load(version)).status).toBe(404);
    expect(await actions()).toEqual(["settings.logo_saved", "settings.logo_removed"]);
  });

  it("refuses anyone else, and a file that is not a picture", async () => {
    await expect(saveLogo(mia, PNG)).rejects.toThrow();
    await expect(removeLogo(mia)).rejects.toThrow();
    await expect(saveLogo(hana, Buffer.from("<svg></svg>".padEnd(80)).toString("base64"))).rejects.toMatchObject({ code: "INVALID" });
    expect((await load()).status).toBe(404);
  });
});
