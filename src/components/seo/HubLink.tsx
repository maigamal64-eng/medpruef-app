"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { trackFunnelEvent } from "@/lib/funnel-events";
import { trackFunnelIntent } from "@/lib/conversion-events";

/** A hub link that records the click-through to a product page (funnel_intent on the hub). */
export default function HubLink({ href, cta, className, children }: { href: string; cta: string; className?: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={className}
      onClick={() => {
        trackFunnelEvent("cta_click", { exam: "kenntnispruefung", cta });
        trackFunnelIntent(`kenntnispruefung-oesterreich-${cta}`);
      }}
    >
      {children}
    </Link>
  );
}
