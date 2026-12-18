import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

type FilterChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  active: boolean;
  label: ReactNode;
  /** Contagem opcional, mostrada ao lado do rótulo. */
  count?: number;
};

/** Pílula de filtro (aria-pressed). Altura de 44 px, igual em toque e mouse. */
export function FilterChip({ active, label, count, className, type = "button", ...props }: FilterChipProps) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors",
        active
          ? "border-accent bg-accent-soft text-accent-soft-fg"
          : "border-line bg-surface text-fg hover:bg-surface-2",
        className,
      )}
      {...props}
    >
      {label}
      {count === undefined ? null : <span className="tabular-nums text-muted">{count}</span>}
    </button>
  );
}
