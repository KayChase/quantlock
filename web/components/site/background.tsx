import { ShieldLayer } from "@/components/site/shield-layer";

/**
 * Decorative site background: deep navy, soft blue glows, flowing light curves, a
 * faint dot grid and a glowing shield-and-lock on the right.
 *
 * Drawn in SVG/CSS (no image file) so it stays sharp on any screen size and adds
 * no download. It sits behind everything (fixed, -z-10), ignores the pointer and
 * is hidden from screen readers. The shield is only bright on wide (xl) screens,
 * where it sits clear of the content column; elsewhere it fades back so it never
 * competes with text.
 */
export function SiteBackground() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {/* soft glows, like light leaking in from the corners */}
      <div
        className="absolute -left-40 -top-40 size-[38rem] rounded-full opacity-60"
        style={{ background: "radial-gradient(closest-side, oklch(0.45 0.2 262 / 55%), transparent)" }}
      />
      <div
        className="absolute -bottom-48 -left-32 size-[42rem] rounded-full opacity-70"
        style={{ background: "radial-gradient(closest-side, oklch(0.42 0.22 262 / 60%), transparent)" }}
      />
      <div
        className="absolute -right-24 top-[6vh] size-[36rem] rounded-full opacity-60"
        style={{ background: "radial-gradient(closest-side, oklch(0.5 0.22 262 / 45%), transparent)" }}
      />

      {/* faint dot grid on the right, fading out toward the middle */}
      <div
        className="absolute inset-y-0 right-0 w-1/2"
        style={{
          backgroundImage: "radial-gradient(circle, oklch(0.65 0.17 262 / 45%) 1px, transparent 1.6px)",
          backgroundSize: "56px 56px",
          maskImage: "linear-gradient(to left, black, transparent)",
          WebkitMaskImage: "linear-gradient(to left, black, transparent)",
        }}
      />

      {/* flowing light curves */}
      <svg className="absolute inset-0 size-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
        <defs>
          <linearGradient id="bg-curve" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#3b6cff" stopOpacity="0" />
            <stop offset="0.45" stopColor="#3b6cff" stopOpacity="0.9" />
            <stop offset="1" stopColor="#5b8cff" stopOpacity="0.15" />
          </linearGradient>
        </defs>
        {[
          "M-60 260 C 160 160, 300 40, 470 -40",
          "M-60 300 C 200 190, 360 110, 560 -30",
          "M120 760 C 420 600, 700 520, 980 560 S 1380 700, 1520 620",
          "M200 820 C 480 690, 760 640, 1010 680 S 1360 790, 1520 720",
          "M760 980 C 980 820, 1200 760, 1520 700",
          "M860 1000 C 1060 870, 1260 820, 1520 800",
        ].map((d, i) => (
          <g key={i}>
            <path d={d} stroke="url(#bg-curve)" strokeWidth={8} strokeOpacity={0.12} strokeLinecap="round" />
            <path d={d} stroke="url(#bg-curve)" strokeWidth={1.4} strokeOpacity={0.75} strokeLinecap="round" />
          </g>
        ))}
      </svg>

      {/* glowing shield with a padlock (faded on signed-in pages) */}
      <ShieldLayer>
      <svg
        className="absolute -right-16 top-[10vh] w-[min(70vw,30rem)] opacity-20 sm:-right-10 sm:w-[min(40vw,32rem)] xl:opacity-80"
        style={{ filter: "drop-shadow(0 0 18px #2f63ff) drop-shadow(0 0 48px #1d4ed8)" }}
        viewBox="0 0 400 460"
        fill="none"
      >
        <path
          d="M200 20 L366 78 V214 C366 318 296 392 200 438 C104 392 34 318 34 214 V78 Z"
          fill="oklch(0.25 0.1 262 / 40%)"
          stroke="#4f7dff"
          strokeWidth={6}
          strokeLinejoin="round"
        />
        <path
          d="M200 44 L344 94 V214 C344 304 284 370 200 412 C116 370 56 304 56 214 V94 Z"
          stroke="#4f7dff"
          strokeOpacity={0.45}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <path d="M160 196 V164 A40 40 0 0 1 240 164 V196" stroke="#3f6df5" strokeOpacity={0.8} strokeWidth={14} strokeLinecap="round" />
        <rect x="140" y="192" width="120" height="104" rx="14" fill="#1f4fd6" fillOpacity={0.7} />
        <circle cx="200" cy="232" r="13" fill="#0b1638" />
        <path d="M193 238 H207 L211 270 H189 Z" fill="#0b1638" />
      </svg>
      </ShieldLayer>
    </div>
  );
}
