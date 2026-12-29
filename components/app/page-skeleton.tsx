import { PageSkeleton as Loader, Shimmer } from "@/components/house/motion";

/** The loading state of every signed-in page, in the shape of a heading and a list. */
export function PageSkeleton() {
  return (
    <Loader label="Loading">
      <div data-page-heading="">
        <div>
          <Shimmer className="mb-1 h-8 w-48 rounded-lg" />
          <Shimmer className="h-5 w-72 max-w-full rounded-lg" />
        </div>
      </div>
      <div data-panel="" className="overflow-clip">
        {[56, 44, 64, 52, 40, 60].map((width, index) => (
          <div key={index} className="flex h-12 items-center gap-4 border-t border-(--edge) px-6 first:border-t-0">
            <Shimmer className="h-4 w-40 max-w-1/3 rounded" />
            <div className="flex-1" style={{ maxWidth: `${width}%` }}>
              <Shimmer className="h-4 w-full rounded" />
            </div>
          </div>
        ))}
      </div>
    </Loader>
  );
}
