import { createFileRoute } from "@tanstack/react-router";
import { DivisionsPage } from "@/components/organization/DivisionsPage";
import { t } from "@/i18n";

export const Route = createFileRoute("/$schoolSlug/_authed/divisions")({
  head: () => ({
    meta: [
      { title: `${t.organization.divisions} — ${t.organization.organization}` },
      { name: "description", content: t.organization.divisionsHint },
      { property: "og:title", content: t.organization.divisions },
      { property: "og:description", content: t.organization.divisionsHint },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DivisionsPage,
});
