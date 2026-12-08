/**
 * Static, pointer-events-none radial aurora background + faint noise texture
 * for the dashboard workspace. Opacity <= 0.25, no animation.
 */
export function AuroraBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div
        className="absolute -top-40 -left-24 h-[520px] w-[520px] rounded-full opacity-20 blur-[110px] dark:opacity-25"
        style={{
          background:
            "radial-gradient(circle, var(--accent-start) 0%, transparent 70%)",
        }}
      />
      <div
        className="absolute top-1/3 -right-32 h-[480px] w-[480px] rounded-full opacity-15 blur-[120px] dark:opacity-20"
        style={{
          background:
            "radial-gradient(circle, var(--accent-end) 0%, transparent 72%)",
        }}
      />
      <div className="aurora-noise absolute inset-0" />
    </div>
  );
}
