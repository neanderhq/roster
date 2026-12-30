import { PageSkeleton as Loader, Shimmer } from "@/components/house/motion";

export function Rows({ count = 6 }: { count?: number }) {
  return (
    <div data-panel="" className="overflow-clip">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex h-12 items-center gap-4 border-t border-(--edge) px-6 first:border-t-0">
          <Shimmer className="h-4 w-40 max-w-1/3 rounded" />
          <div className="flex-1" style={{ maxWidth: `${[56, 44, 64, 52, 40, 60][index % 6]}%` }}>
            <Shimmer className="h-4 w-full rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The list of a tab that is on its way. */
export function RowsSkeleton() {
  return (
    <Loader label="Loading">
      <Rows />
    </Loader>
  );
}
