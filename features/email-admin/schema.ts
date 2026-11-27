import { z } from "zod";

// Shared by the server and the browser. No server-only imports.

export const retryEmailSchema = z.object({ id: z.string().uuid() });
export const retryAllSchema = z.object({});
