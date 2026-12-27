"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import TelegramSdkLoader from "./TelegramSdkLoader";
import { installAdminNavigationBoundary, isAdminPath } from "@/lib/admin-route";
import ConsentGatedAnalytics from "./ConsentGatedAnalytics";
import ConsentGatedMetaPixel from "./ConsentGatedMetaPixel";
import ConsentGatedRedditPixel from "./ConsentGatedRedditPixel";
import WhopPixel from "./WhopPixel";
import { hasSensitiveAnalyticsLocation } from "@/lib/telemetry-normalize";
import { telegramSignInPending } from "@/lib/auth";

export default function PublicIntegrations() {
  const pathname = usePathname();
  useLayoutEffect(() => installAdminNavigationBoundary(window), []);
  if (!pathname || isAdminPath(pathname)) return null;
  // Authentication callbacks are tracking-free. The Telegram bearer has
  // already left the address bar, but remains pending in this tab until the
  // single-use exchange succeeds or is permanently rejected. A signed-in phone
  // never uses its token (no choice page), so there it must not hold them back.
  if (typeof window !== "undefined" && (
    telegramSignInPending() || hasSensitiveAnalyticsLocation(window.location)
  )) return null;
  return <>
    <TelegramSdkLoader />
    <ConsentGatedAnalytics />
    <ConsentGatedMetaPixel />
    <ConsentGatedRedditPixel />
    <WhopPixel />
  </>;
}
