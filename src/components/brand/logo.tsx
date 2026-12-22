import { cn } from "@/lib/utils";
import { LOGO_D, LOGO_INE, LOGO_SIZE, LOGO_ZOQ } from "./logo-paths";

/** Brown on light surfaces; cream in dark mode and on the always-dark side menu. */
const INK = "fill-[#33221c] dark:fill-[#fbf8f2] in-[.ink-rail]:fill-[#fbf8f2]";

/** Dinezoq logo. `compact` shows only the "D". */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <svg
      role="img"
      aria-label="Dinezoq"
      viewBox={compact ? "0 0 330 348" : `0 0 ${LOGO_SIZE.width} ${LOGO_SIZE.height}`}
      fillRule="evenodd"
      className={cn("h-7 w-auto shrink-0", className)}
    >
      <path className={INK} d={LOGO_D} />
      {!compact && (
        <>
          <path className={INK} d={LOGO_INE} />
          <path className="fill-[#d4490e] dark:fill-[#ec6a32] in-[.ink-rail]:fill-[#ec6a32]" d={LOGO_ZOQ} />
        </>
      )}
    </svg>
  );
}
