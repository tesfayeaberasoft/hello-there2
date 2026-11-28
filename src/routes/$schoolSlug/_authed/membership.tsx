import { createFileRoute } from "@tanstack/react-router";
import { MembershipPage } from "@/components/membership/MembershipPage";

export const Route = createFileRoute("/$schoolSlug/_authed/membership")({ component: MembershipPage });
