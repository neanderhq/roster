"use client";

import { useState, type ReactNode } from "react";
import { PanelLeftClose, PanelLeftOpen, UsersRound } from "lucide-react";

export function Sidebar({ brand, children }: { brand: ReactNode; children: ReactNode }) {
  const [compact, setCompact] = useState(false);
  const label = compact ? "Expand navigation" : "Collapse navigation";
  return (
    <aside className="family-sidebar" data-ui="sidebar" data-compact={compact}>
      <div className="family-brand">
        {!compact && brand}
        <button type="button" data-ui="rail-toggle" aria-label={label} title={label}
          aria-expanded={!compact} onClick={() => setCompact(!compact)}>
          {compact ? <span data-ui="brand-mark" aria-hidden="true">
            <UsersRound /><PanelLeftOpen />
          </span> : <PanelLeftClose aria-hidden />}
        </button>
      </div>
      {children}
    </aside>
  );
}
