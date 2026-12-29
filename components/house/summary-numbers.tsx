// Two to six numbers in equal columns over the whole panel, a thin line between them. Copy unchanged. Styles live in standard.css.

type Item = {
  label: string
  value: number
  /** Small, after the number: "days" beside others that count something else. */
  unit?: string
  /** Colors the number while it is above zero, because somebody has to act on it. */
  attention?: "warning" | "critical"
}

/** `inset` when it already sits in a panel, under a title. */
export function SummaryNumbers({ label, items, inset }: { label: string; items: readonly Item[]; inset?: boolean }) {
  return (
    <div data-panel={inset ? undefined : ""} data-summary="">
      <dl aria-label={label} data-count={items.length}>
        {items.map(({ label, value, unit, attention }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-tone={value === 0 ? "quiet" : attention}>{value.toLocaleString("en")}{unit && <small> {unit}</small>}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
