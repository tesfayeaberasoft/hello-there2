import { createFileRoute, Navigate } from "@tanstack/react-router";
import { DashboardPage } from "@/routes/_authenticated/dashboard";
import { useCurrentUser } from "@/hooks/use-session";
import { homeRouteForRole } from "@/lib/rules/tenant-routing";

export const Route = createFileRoute("/$schoolSlug/_authed/dashboard")({ component: SchoolDashboard });

function SchoolDashboard() {
  const { schoolSlug } = Route.useParams();
  const role = useCurrentUser()?.role;
  const home = homeRouteForRole(role);
  // Department heads never see the Chairperson/Teacher dashboard; send them to their own workspace.
  if (home !== "/$schoolSlug/dashboard") return <Navigate to={home} params={{ schoolSlug }} replace />;
  return <DashboardPage />;
}
