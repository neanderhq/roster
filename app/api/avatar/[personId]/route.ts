import "server-only";
import { loadPicture } from "@/features/pictures/service";
import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";

export const dynamic = "force-dynamic";

/** Someone's picture, for people who are signed in and may see that person. */
export const GET = authorizedRoute(policies.viewDirectory, async (viewer, request) => {
  const { pathname, searchParams } = new URL(request.url);
  const picture = await loadPicture(viewer, decodeURIComponent(pathname.split("/").at(-1)!));
  if (!picture) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(picture.image), {
    headers: {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": searchParams.get("v") === picture.version ? "private, max-age=31536000, immutable" : "private, no-cache",
    },
  });
});
