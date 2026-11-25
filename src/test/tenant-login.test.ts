import { beforeEach, describe, expect, it } from "vitest";
import { api } from "@/services/api";
import { useAuth } from "@/stores/auth";
import { useDb } from "@/stores/db";
import { usePlatform } from "@/stores/platform";
import { migrateTenantState, useTenant } from "@/stores/tenant";
import { DEMO_PASSWORD } from "@/data/mock";
import { newStudent } from "@/components/students/StudentProfile";
import { t } from "@/i18n";

beforeEach(() => {
  localStorage.clear();
  useAuth.getState().clear();
  usePlatform.setState({ adminToken: null, managers: [] });
  useTenant.setState({ schools: migrateTenantState({}, 0).schools, activeSlug: null });
  useDb.getState().activateTenant(null);
});

describe("/:schoolSlug/login", () => {
  it("signs in the assigned School Manager (የሰንበት ትምህርት ቤቱ ሰብሳቢ) with trimmed, case-insensitive username", async () => {
    const school = useTenant.getState().registerSchool({ schoolName: "ሀዋሳ", slug: "hawassa-login", location: "ሀዋሳ", phone: "+251911000001", email: "", status: "active" });
    const mgr = usePlatform.getState().assignManager(school.id, { fullName: "ሰብሳቢ", username: "sebsabi", phone: "" });
    const res = await api.auth.login({ username: "  SebSabi ", password: mgr.password!, schoolSlug: school.slug });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.user.role).toBe("manager");
  });

  it("signs in a newly registered student with their username and initial password", async () => {
    const school = useTenant.getState().registerSchool({ schoolName: "ጎንደር", slug: "gondar-login", location: "ጎንደር", phone: "+251911000002", email: "", status: "active" });
    useDb.getState().activateTenant(school);
    const classId = useDb.getState().classes[0]!.id;
    const reg = useDb.getState().registerStudent({ ...newStudent(), fullName: "ሳሙኤል ታደሰ", gender: "M", birthDate: "2012-01-01", classId, username: "samuel" });
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;
    expect(reg.value.password).toBeTruthy();
    expect(reg.value.tenantId).toBe(school.id);

    const bad = await api.auth.login({ username: "samuel", password: "wrong", schoolSlug: school.slug });
    expect(bad.ok).toBe(false);
    const res = await api.auth.login({ username: "Samuel", password: reg.value.password!, schoolSlug: school.slug });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.user.studentId).toBe(reg.value.id);
  });

  it("reports a suspended student as inactive, not as a wrong password", async () => {
    const school = useTenant.getState().registerSchool({ schoolName: "ደሴ", slug: "dessie-login", location: "ደሴ", phone: "+251911000003", email: "", status: "active" });
    useDb.getState().activateTenant(school);
    const classId = useDb.getState().classes[0]!.id;
    const reg = useDb.getState().registerStudent({ ...newStudent(), fullName: "ማርታ", gender: "F", birthDate: "2012-01-01", classId, username: "marta" });
    if (!reg.ok) throw new Error("register failed");
    useDb.getState().setStudentActive(reg.value.id, false);
    const res = await api.auth.login({ username: "marta", password: reg.value.password!, schoolSlug: school.slug });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe(t.login.inactive);
  });

  it("signs in the Baja sample user", async () => {
    const res = await api.auth.login({ username: "finance", password: DEMO_PASSWORD, schoolSlug: "baja" });
    expect(res.ok).toBe(true);
  });
});
