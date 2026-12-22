/** Creases fanning out from the point where the hand grips the page. */
const FOLDS = [-74, -58, -43, -28, -13, 4, 19, 34, 49, 63, 77].map((deg, i) => ({
  deg,
  len: [250, 330, 290, 350, 240, 330, 260, 345, 280, 335, 245][i],
  w: [13, 17, 12, 18, 11, 16, 12, 18, 13, 16, 12][i],
}));

export function ClothFolds({ className }: { className?: string }) {
  return (
    <svg viewBox="-400 0 800 380" preserveAspectRatio="xMidYMin meet" aria-hidden="true" className={className}>
      <g style={{ filter: "blur(2.5px)" }}>
        {FOLDS.map(({ deg, len, w }) => (
          <g key={deg} transform={`rotate(${-deg}) `}>
            <path d={`M0 14 C${w * 0.3} ${len * 0.3} ${w} ${len * 0.6} ${w * 0.5} ${len} C${-w * 0.2} ${len * 0.65} ${-w * 0.35} ${len * 0.35} 0 14Z`} className="cloth-shade" />
            <path d={`M-3 16 C${-w * 0.3} ${len * 0.35} ${-w * 0.2} ${len * 0.6} ${w * 0.2} ${len * 0.9} C${-w} ${len * 0.6} ${-w * 0.9} ${len * 0.3} -3 16Z`} className="cloth-light" />
          </g>
        ))}
      </g>
    </svg>
  );
}
