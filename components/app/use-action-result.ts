"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import type { ErrorCode, FieldErrors, Result } from "@/lib/errors";

type Handlers<T> = {
  success?: string | ((data: T) => string);
  /** Called with field errors (INVALID, DUPLICATE) so the form can show them next to the inputs. */
  onFieldErrors?: (errors: FieldErrors) => void;
  /** Called on STALE so the page can show the StaleSaveNotice. */
  onStale?: () => void;
  onSuccess?: (data: T) => void;
};

const TOASTS: Partial<Record<ErrorCode, string>> = {
  NOT_FOUND: "That could not be found.",
  MAINTENANCE: "Neander Employee Directory & Leave is read-only for maintenance. Try again later.",
  RETRY: "That clashed with another change. Please try again.",
};

/** Maps a Server Action `Result` to a toast, form errors or a stale notice. Returns whether it succeeded. */
export function useActionResult() {
  return useCallback(<T,>(result: Result<T>, handlers: Handlers<T> = {}): boolean => {
    if (result.ok) {
      const message = typeof handlers.success === "function" ? handlers.success(result.data) : handlers.success;
      if (message) toast.success(message);
      handlers.onSuccess?.(result.data);
      return true;
    }
    if ((result.code === "INVALID" || result.code === "DUPLICATE") && result.fieldErrors && handlers.onFieldErrors) {
      handlers.onFieldErrors(result.fieldErrors);
      return false;
    }
    if (result.code === "STALE" && handlers.onStale) {
      handlers.onStale();
      return false;
    }
    toast.error(TOASTS[result.code] ?? result.message);
    return false;
  }, []);
}
