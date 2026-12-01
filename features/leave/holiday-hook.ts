import type { Tx } from "@/lib/db/tx";
import type { IsoDate } from "@/lib/dates/iso";

/**
 * Called inside the same transaction as every holiday change, with the dates affected.
 * A no-op until the leave engine arrives; it will then recalculate the working days of
 * requests that cover those dates.
 */
export async function onHolidaysChanged(tx: Tx, dates: readonly IsoDate[]): Promise<void> {
  void tx;
  void dates;
}
