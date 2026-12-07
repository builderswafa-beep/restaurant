import { cn } from "@/lib/utils";

const LABEL = { veg: "Vegetarian", non_veg: "Non-vegetarian", egg: "Contains egg" } as const;

/** Indian-style food mark: green square-dot (veg), brown triangle (non-veg), amber dot (egg). */
export function DietMark({ diet, className }: { diet: keyof typeof LABEL; className?: string }) {
  const color = diet === "veg" ? "border-green-700 text-green-700" : diet === "non_veg" ? "border-red-800 text-red-800" : "border-amber-600 text-amber-600";
  return (
    <span role="img" aria-label={LABEL[diet]} title={LABEL[diet]} className={cn("inline-grid size-3.5 shrink-0 place-items-center rounded-[2px] border-[1.5px]", color, className)}>
      {diet === "non_veg" ? (
        <span className="size-0 border-x-[3.5px] border-b-[6px] border-x-transparent border-b-current" />
      ) : (
        <span className="size-1.5 rounded-full bg-current" />
      )}
    </span>
  );
}
