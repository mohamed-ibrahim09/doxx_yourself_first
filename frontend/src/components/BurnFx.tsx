import '../styles/burn.css';

const N = 14;
export const BURN_MS = 2000;

/**
 * "Burn original" effect drawn over the original preview: a scorch front sweeps down, then the photo falls away in
 * shredded strips. Pure CSS transforms/opacity. aria-hidden and pointer-events none; the caller owns timing (BURN_MS).
 */
export default function BurnFx({ src }: { src: string }) {
  return (
    <div className="burnfx" aria-hidden="true">
      {Array.from({ length: N }, (_, i) => {
        const l = (i / N) * 100, r = 100 - ((i + 1) / N) * 100;
        const tilt = ((i * 7) % 5 - 2) * 3;
        return (
          <div
            key={i}
            className="burnfx__strip"
            style={{
              clipPath: `inset(0 ${r}% 0 ${l}%)`,
              backgroundImage: `url("${src}")`,
              ['--dx' as string]: `${((i * 13) % 7 - 3) * 5}px`,
              ['--rot' as string]: `${tilt}deg`,
              animationDelay: `${650 + ((i * 37) % 9) * 55}ms`,
            }}
          />
        );
      })}
      <div className="burnfx__scorch" />
      <div className="burnfx__edge" />
      <div className="burnfx__label mono">SHREDDING ORIGINAL…</div>
    </div>
  );
}
