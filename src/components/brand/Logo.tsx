import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * ═══ THE MARK AND THE WORDMARK ═══════════════════════════════════════════════
 *
 * Geometric `</>` brand mark matching `src/app/icon.svg` paired with the
 * stacked `HYPER` / `AI PLATFORM` lockup.
 */
export function LogoMark({ className, size = 24 }: { className?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      <polygon
        points="14.22,7.53 2.5,14.8 2.5,17.2 10.18,21.96 11.22,18.25 7.6,16 12.74,12.81"
        fill="#0B1224"
      />
      <polygon points="17.3,4.2 21.3,4.2 14.7,27.8 10.7,27.8" fill="#1B49D8" />
      <polygon
        points="17.78,24.47 29.5,17.2 29.5,14.8 21.82,10.04 20.78,13.75 24.4,16 19.26,19.19"
        fill="#0B1224"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex flex-col leading-none", className)}>
      <span className="text-[14px] font-bold tracking-[0.14em] text-[#0B1224]">
        {BRAND.wordmarkTitle}
      </span>
      <span className="mt-0.5 text-[8.5px] font-medium tracking-[0.2em] text-ink-3">
        {BRAND.wordmarkSubtitle}
      </span>
    </span>
  );
}

/** Mark + wordmark, linking home. */
export function Logo({ className, href = "/", markSize = 26 }: { className?: string; href?: string; markSize?: number }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5", className)} aria-label={`${BRAND.name} home`}>
      <LogoMark size={markSize} />
      <Wordmark />
    </Link>
  );
}
