import { createFileRoute } from "@tanstack/react-router";
import { EducationPage } from "@/components/education/EducationPage";

export const Route = createFileRoute("/$schoolSlug/_authed/education")({ component: EducationPage });
