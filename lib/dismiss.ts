import type { ComponentProps } from "react";
import type { Dialog } from "radix-ui";

type Content = ComponentProps<typeof Dialog.Content>;

/** Something in an open drawer or window is being sent or read: a button shows the loader. */
const working = () => document.querySelector("[role=dialog][data-state=open] button [data-loader]") !== null;
/** A list, menu or calendar opened from inside. It is the top layer, so it closes alone. */
const listOpen = () => document.querySelector("[data-radix-popper-content-wrapper] > [data-state=open]:is([role=dialog], [role=listbox], [role=menu])") !== null;

/**
 * How every drawer and window answers a press on the page behind it: it closes as with its Close button.
 * It stays while it is working, when only a list inside it was open, and when a message in the corner was pressed.
 */
export function dismissal({ onInteractOutside, onEscapeKeyDown }: Pick<Content, "onInteractOutside" | "onEscapeKeyDown">) {
  return {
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
