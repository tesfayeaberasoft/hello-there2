import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, KeyRound, Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/common/Field";
import { SchoolLogo } from "@/components/brand/SchoolLogo";
import { useBrandingImage } from "@/hooks/use-branding-image";
import { api } from "@/services/api";
import { useAuth } from "@/stores/auth";
import { useDb } from "@/stores/db";
import { usePlatform } from "@/stores/platform";
import { useTenant } from "@/stores/tenant";
import { validatePasswordChange } from "@/lib/rules/schools";
import { isDemoTenant } from "@/lib/rules/tenant-data";
import { DEMO_PASSWORD, SCHOOL_NAME } from "@/data/mock";
import { ACCENT, type Accent } from "@/lib/accent";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import type { Role } from "@/types/models";

const ROLE_ACCENT: Record<Role, Accent> = {
  manager: "brand",
  finance: "gold",
  asset: "orange",
  teacher: "success",
  development: "lime",
  mezmur: "rose",
  student: "sky",
};

const DEMO_ROLES: Role[] = ["manager", "finance", "asset", "teacher", "development", "mezmur", "student"];

interface LoginFormProps {
  schoolName?: string;
  location?: string;
  slug?: string;
  suspended?: boolean;
  schoolId?: string;
  logoUrl?: string;
  loginBgUrl?: string;
}

export function LoginForm({ schoolName = SCHOOL_NAME, location, slug, suspended = false, schoolId = "", logoUrl = "", loginBgUrl = "" }: LoginFormProps) {
  const background = useBrandingImage(schoolId, "login_bg_url", loginBgUrl);
  const [failedBackground, setFailedBackground] = useState("");
  const customBackground = !!background && failedBackground !== background;
  const navigate = useNavigate();
  const setSession = useAuth((s) => s.setSession);
  const userId = useAuth((s) => s.userId);
  const tenantSlug = useAuth((s) => s.tenantSlug);
  // Demo shortcuts list only this school's own accounts, never another school's people.
  const demoUsers = useDb((s) => s.users);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const [pendingAuth, setPendingAuth] = useState<{ userId: string; fullName: string; token: string } | null>(null);
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [passErr, setPassErr] = useState<string | null>(null);

  const redirectTo = slug ? `/${slug}/dashboard` : "/dashboard";
  const showDemoShortcuts =
    (!slug || isDemoTenant(slug)) &&
    DEMO_ROLES.some((role) => demoUsers.some((x) => x.role === role && x.active));

  useEffect(() => {
    if (userId && (slug ? tenantSlug === slug : true)) void navigate({ to: redirectTo, replace: true });
  }, [userId, tenantSlug, slug, navigate, redirectTo]);

  const signIn = async (u: string, p: string) => {
    setBusy(true);
    setError(null);
    const res = await api.auth.login({ username: u, password: p, ...(slug ? { schoolSlug: slug } : {}) });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (res.data.user.mustChangePassword) {
      setPendingAuth({ userId: res.data.user.id, fullName: res.data.user.fullName, token: res.data.token });
      setNewPass("");
      setConfirmPass("");
      setPassErr(null);
      return;
    }
    setSession(res.data.user.id, res.data.token, slug);
    if (slug) useTenant.getState().setActiveSlug(slug);
    toast.success(`${t.login.welcomeBack}፣ ${res.data.user.fullName}`);
    void navigate({ to: redirectTo });
  };

  const submitNewPassword = (e: FormEvent) => {
    e.preventDefault();
    if (!pendingAuth) return;
    const errCode = validatePasswordChange(newPass, confirmPass);
    if (errCode) {
      setPassErr(errCode === "length" ? t.tenant.passwordTooShort : errCode === "mismatch" ? t.tenant.passwordMismatch : t.validation.required);
      return;
    }
    usePlatform.getState().changeManagerPassword(pendingAuth.userId, newPass);
    if (useDb.getState().users.some((x) => x.id === pendingAuth.userId)) {
      useDb.getState().updateUser(pendingAuth.userId, { mustChangePassword: false, password: newPass });
    }
    setSession(pendingAuth.userId, pendingAuth.token, slug);
    if (slug) useTenant.getState().setActiveSlug(slug);
    setPendingAuth(null);
    toast.success(t.tenant.passwordUpdated);
    void navigate({ to: redirectTo });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (suspended) {
      setError(t.tenant.suspendedBody);
      return;
    }
    if (!username.trim() || !password) {
      setError(t.validation.required);
      return;
    }
    void signIn(username, password);
  };

  return (
    <div className={cn("login-page grid min-h-svh max-w-full grid-cols-1 overflow-x-hidden lg:grid-cols-[55fr_45fr]", customBackground && "login-custom") }>
      <section className="login-church relative isolate flex overflow-hidden bg-navy-deep text-navy-foreground">
        <img
          src={customBackground ? background : "/church-fallback.jpg"}
          alt={customBackground ? t.tenant.background : t.login.churchPhotoAlt}
          onError={() => setFailedBackground(background)}
          className="login-church-photo pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <div className="login-photo-shade pointer-events-none absolute inset-0" />
        <div className="login-photo-vignette pointer-events-none absolute inset-0" />
        <div className="login-brand relative z-[1] flex w-full flex-col justify-between gap-5 px-5 py-5 sm:px-8 sm:py-7 lg:justify-center lg:px-12 lg:py-10">
          <div className="login-hero-stack flex min-h-0 flex-1 flex-col justify-between lg:my-auto lg:flex-none lg:items-center lg:justify-center lg:gap-7 lg:text-center">
            <div className="flex items-center justify-center gap-3 text-center sm:justify-start sm:text-left lg:flex-col lg:justify-center lg:gap-4 lg:text-center">
              <SchoolLogo schoolId={schoolId} reference={logoUrl} className="h-14 w-14 shrink-0 sm:h-16 sm:w-16 lg:h-20 lg:w-20 xl:h-24 xl:w-24" />
              <div className="min-w-0">
                <h1 className="font-display text-sm font-bold leading-relaxed text-navy-foreground sm:text-lg lg:text-3xl lg:font-extrabold lg:drop-shadow-md xl:text-4xl">{schoolName}</h1>
                {location && (
                  <p className="mt-0.5 text-xs font-medium text-navy-foreground/85 sm:text-sm lg:text-base">{location}</p>
                )}
                <p className="text-[11px] leading-relaxed text-navy-foreground/75 sm:text-sm lg:text-lg lg:font-bold lg:text-gold xl:text-xl">{t.login.systemTitle}</p>
              </div>
            </div>
            <div className="login-hero-footer text-center sm:text-left lg:text-center">
              <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-brand sm:mx-0 lg:mx-auto lg:mb-5 lg:h-1.5 lg:w-20" />
              <p className="font-display text-base font-bold leading-snug text-navy-foreground sm:text-xl lg:drop-shadow xl:text-2xl">{t.login.tagline}</p>
              <p className="login-hero-copyright mt-2 text-[10px] leading-relaxed text-navy-foreground/65 sm:text-xs lg:absolute lg:bottom-0 lg:left-0 lg:mt-auto lg:w-full lg:pb-4 lg:text-center lg:text-sm lg:font-semibold lg:text-navy-foreground/85">© {schoolName}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="login-controls relative z-10 flex min-w-0 max-w-full items-start justify-center px-4 py-7 sm:px-6 lg:min-h-svh lg:items-center lg:px-10 lg:py-12">
        <div className="login-form w-full min-w-0 max-w-md rounded-lg border border-border bg-card p-5 text-card-foreground shadow-lift sm:p-8">
          <h2 className="text-2xl font-bold">{t.login.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.login.subtitle}</p>

          {suspended && (
            <div className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
              {t.tenant.suspendedBody}
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-5 space-y-3 sm:mt-6 sm:space-y-4" noValidate>
            <Field label={t.login.username} htmlFor="username">
              <Input
                id="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t.login.usernamePh}
                className="h-12 rounded-xl"
              />
            </Field>
            <Field label={t.login.password} htmlFor="password">
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.login.passwordPh}
                  className="h-12 rounded-xl pr-12"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? t.login.hide : t.login.show}
                  title={show ? t.login.hide : t.login.show}
                  aria-pressed={show}
                  className="tap absolute right-0.5 top-1/2 h-11 w-11 -translate-y-1/2 rounded-lg text-muted-foreground hover:bg-muted"
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </Field>
            {error && (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive animate-pop">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy || suspended} className="tap h-12 w-full rounded-xl bg-gradient-brand text-base shadow-glow">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <LogIn className="h-5 w-5" />}
              {busy ? t.login.signingIn : t.login.submit}
            </Button>
            <Button type="button" variant="link" onClick={() => setForgot(true)} className="tap w-full whitespace-normal text-sm font-medium text-primary">
              {t.login.forgot}
            </Button>
          </form>

          {showDemoShortcuts && (
            <div className="mt-6 border-t pt-5">
              <p className="text-sm font-semibold text-navy">{t.login.demoTitle}</p>
              <p className="text-xs text-muted-foreground">{t.login.demoHint}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {DEMO_ROLES.map((role) => {
                  const u = demoUsers.find((x) => x.role === role && x.active);
                  if (!u) return null;
                  const a = ACCENT[ROLE_ACCENT[role]];
                  return (
                    <Button
                      key={role}
                      type="button"
                      variant="outline"
                      disabled={busy || suspended}
                      onClick={() => void signIn(u.username, DEMO_PASSWORD)}
                      className={cn(
                        "tap h-auto min-w-0 justify-start gap-2 whitespace-normal rounded-lg border px-2.5 py-2 text-left text-xs font-medium leading-relaxed text-navy transition-shadow hover:shadow-card",
                        a.border,
                      )}
                    >
                      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", a.solid)} />
                      <span className="min-w-0">{t.roles[role]}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      <Dialog open={forgot} onOpenChange={setForgot}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-brand" /> {t.login.forgotTitle}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">{t.login.forgotBody}</DialogDescription>
          </DialogHeader>
          <Button className="tap" onClick={() => setForgot(false)}>
            {t.actions.close}
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingAuth} onOpenChange={(o) => !o && setPendingAuth(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.tenant.changePasswordTitle}</DialogTitle>
            <DialogDescription>{t.tenant.changePasswordSubtitle}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitNewPassword} className="space-y-3">
            <Field label={t.tenant.newPassword} htmlFor="new-pass">
              <Input id="new-pass" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            </Field>
            <Field label={t.tenant.confirmPassword} htmlFor="confirm-pass">
              <Input id="confirm-pass" type="password" value={confirmPass} onChange={(e) => setConfirmPass(e.target.value)} />
            </Field>
            {passErr && <p role="alert" className="text-sm text-destructive">{passErr}</p>}
            <Button type="submit" className="tap w-full">{t.actions.save}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
