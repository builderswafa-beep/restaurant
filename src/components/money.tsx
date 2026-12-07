import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export function Money({
  minor,
  currency = "INR",
  className,
}: {
  minor: number;
  currency?: string;
  className?: string;
}) {
  return <span className={cn("tabular", className)}>{formatMoney(minor, currency)}</span>;
}
