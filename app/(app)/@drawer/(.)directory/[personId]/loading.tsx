import { Heartbeat } from "@/components/app/page-loader";
import { SheetHeader, SheetTitle } from "@/components/ui/sheet";

export default function LoadingProfile() {
  return (
    <>
      <SheetHeader className="sr-only">
        <SheetTitle>Profile</SheetTitle>
      </SheetHeader>
      <Heartbeat small label="Loading the profile" className="flex-1" />
    </>
  );
}
