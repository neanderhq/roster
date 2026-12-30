import { useRef, type ComponentProps } from "react";
import type { Dialog } from "radix-ui";

type Content = ComponentProps<typeof Dialog.Content>;

/** Something in an open drawer or window is being sent or read: a button shows the loader. */
const working = () => document.querySelector("[role=dialog][data-state=open] button [data-loader]") !== null;
/** A list, menu or calendar opened from inside. It is the top layer, so it closes alone. */
const listOpen = () => document.querySelector("[data-radix-popper-content-wrapper] > [data-state=open]:is([role=dialog], [role=listbox], [role=menu])") !== null;

/**
 * How every drawer and window answers a press on the page behind it: it closes as with its Close button.
 * It stays while it is working, when only a list inside it was open, and when a message in the corner was pressed.
 * Closed, the focus goes back to what opened it, also when that was a link and not a trigger.
 */
export function useDismissal({ onInteractOutside, onEscapeKeyDown, onOpenAutoFocus, onCloseAutoFocus }: Pick<Content, "onInteractOutside" | "onEscapeKeyDown" | "onOpenAutoFocus" | "onCloseAutoFocus">) {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus(event) {
      opener.current = document.activeElement;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus(event) {
      onCloseAutoFocus?.(event);
      const from = opener.current;
      if (event.defaultPrevented || !(from instanceof HTMLElement) || !from.isConnected || from === document.body) return;
      event.preventDefault();
      from.focus({ preventScroll: true });
    },
    onInteractOutside(event) {
      onInteractOutside?.(event);
      const { target } = event.detail.originalEvent;
      if (working() || listOpen() || (target instanceof Element && target.closest("[data-sonner-toaster]"))) event.preventDefault();
    },
    onEscapeKeyDown(event) {
      onEscapeKeyDown?.(event);
      if (working()) event.preventDefault();
    },
  } satisfies Partial<Content>;
}

/** For the Close button in the corner. */
export const closeUnlessWorking: ComponentProps<typeof Dialog.Close>["onClick"] = (event) => {
  if (working()) event.preventDefault();
};
