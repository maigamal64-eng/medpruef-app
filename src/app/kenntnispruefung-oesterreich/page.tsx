import HubLangSwitch from "@/components/seo/HubLangSwitch";
import KenntnispruefungOesterreichBody from "@/components/seo/KenntnispruefungOesterreichBody";
import { hubArabicEnabled } from "@/lib/seo/kenntnispruefung-oesterreich-copy";

/**
 * /kenntnispruefung-oesterreich: Austria-first hub (kr-1). Sittings come from
 * OFFICIAL_SITTINGS at render time; the page is rebuilt hourly so a passed
 * sitting ages out without a deploy.
 */
export const revalidate = 3600;

export default function KenntnispruefungOesterreichPage() {
  const arEnabled = hubArabicEnabled();
  const now = new Date();
  return (
    <HubLangSwitch
      arEnabled={arEnabled}
      panels={{
        de: <KenntnispruefungOesterreichBody lang="de" now={now} />,
        en: <KenntnispruefungOesterreichBody lang="en" now={now} />,
        ...(arEnabled ? { ar: <KenntnispruefungOesterreichBody lang="ar" now={now} /> } : {}),
      }}
    />
  );
}
