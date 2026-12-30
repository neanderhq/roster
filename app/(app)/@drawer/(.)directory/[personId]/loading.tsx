import { Shimmer } from "@/components/house/motion";
import { SheetBody, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export default function LoadingProfile() {
  return (
    <>
      <SheetHeader className="flex-row items-center gap-4">
        <SheetTitle className="sr-only">Loading the profile</SheetTitle>
        <Shimmer className="size-16 rounded-full" />
        <div className="flex flex-col gap-2">
          <Shimmer className="h-5 w-40 rounded" />
          <Shimmer className="h-4 w-52 rounded" />
        </div>
      </SheetHeader>
      <SheetBody className="flex flex-col gap-6">
        <Shimmer className="h-44 rounded-xl" />
        <Shimmer className="h-32 rounded-xl" />
      </SheetBody>
    </>
  );
}
