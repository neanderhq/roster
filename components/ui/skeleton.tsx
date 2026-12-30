import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      data-loader="shimmer"
      className={cn("rounded-lg", className)}
      {...props}
    />
  )
}

export { Skeleton }
