import { customType } from "drizzle-orm/pg-core";

/**
 * `citext` comes from the extension created in `drizzle/0000_extensions.sql`, which
 * is why that migration must always stay ordered before any table using this type.
 * Declared as a Drizzle custom type so `drizzle-kit generate` emits and diffs the
 * column as `citext` rather than `text`.
 */
export const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});
