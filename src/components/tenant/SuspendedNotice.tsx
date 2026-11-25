import { Outlet, useNavigate } from "@tanstack/react-router";
import { useTenantContext } from "@/context/tenant";
import { AppShell } from "@/components/layout/AppShell";
import { LogoMark } from "@/components/brand/Logo";
import { useCurrentUser } from "@/hooks/use-session";
import { useAuth } from "@/stores/auth";
import { t } from "@/i18n";
import { ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";

export function SuspendedNotice({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const school = useTenantContext()?.school;
  const [hydrated, setHydrated] = useState(false);
  const currentUser = useCurrentUser();
  const hasSession = useAuth((s) => Boolean(s.userId && s.token));

  useEffect(() => setHydrated(true), []);
  useEffect(() => {
    if (hydrated && school?.status !== "suspended" && (!hasSession || !currentUser || !currentUser.active)) {
      void navigate({ to: "/$schoolSlug/login", params: { schoolSlug: slug }, replace: true });
    }
  }, [hydrated, school?.status, hasSession, currentUser, navigate, slug]);

  if (!hydrated) {
    return (
      <div className="grid min-h-screen place-items-center bg-hero">
        <div className="flex flex-col items-center gap-3 text-navy-foreground">
          <LogoMark className="h-16 w-16 animate-float" />
          <p className="text-sm opacity-80">{t.shell.loadingApp}</p>
        </div>
      </div>
    );
  }

  if (school?.status === "suspended") {
    return (
      <div className="grid min-h-screen place-items-center bg-hero p-4">
        <div className="max-w-md rounded-xl border border-black/10 bg-white p-6 text-center shadow-lift">
          <ShieldAlert className="mx-auto h-12 w-12 text-destructive" />
          <h2 className="mt-3 text-lg font-bold text-navy">{t.tenant.suspendedTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.tenant.suspendedBody}</p>
        </div>
      </div>
    );
  }

  if (!hasSession || !currentUser || !currentUser.active) {
    return (
      <div className="grid min-h-screen place-items-center bg-hero">
        <div className="flex flex-col items-center gap-3 text-navy-foreground">
          <LogoMark className="h-16 w-16 animate-float" />
          <p className="text-sm opacity-80">{t.shell.loadingApp}</p>
        </div>
      </div>
    );
  }

  return <AppShell><Outlet /></AppShell>;
}
