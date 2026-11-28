import { describe, expect, it } from "vitest";
import { NAV, navFor, primaryNavFor, homeNavPath } from "@/components/layout/nav-config";
import { can } from "@/lib/permissions";
import { homeRouteForRole } from "@/lib/rules/tenant-routing";

const keys = (r: Parameters<typeof navFor>[0]) => navFor(r).map((n) => n.key);

describe("role-isolated navigation", () => {
  it("chairperson keeps every menu except membership, education and divisions", () => {
    const expected = NAV.filter((n) => can("school_manager", n.perm) && !["membership", "education", "divisions"].includes(n.key)).map((n) => n.key);
    expect(keys("school_manager")).toEqual(expected);
    expect(keys("school_manager")).toEqual(expect.arrayContaining(["dashboard", "students", "classes", "attendance", "finance", "assets", "reports", "events", "announcements", "departments", "admin"]));
    for (const k of ["membership", "education", "divisions"]) expect(keys("school_manager")).not.toContain(k);
  });
  it("teacher has no education or divisions menu", () => {
    expect(keys("teacher")).not.toContain("education");
    expect(keys("teacher")).not.toContain("divisions");
    expect(keys("teacher")).toEqual(expect.arrayContaining(["dashboard", "students", "classes", "attendance"]));
  });
  it("membership head gets only the membership workspace", () => {
    expect(keys("membership_head")).toEqual(["m-home", "m-register", "m-attendance", "m-followup", "m-roles"]);
    expect(navFor("membership_head").every((n) => n.to === "/membership" || n.to === "/attendance")).toBe(true);
    expect(primaryNavFor("membership_head").every((n) => n.key.startsWith("m-"))).toBe(true);
    expect(homeRouteForRole("membership_head")).toBe("/$schoolSlug/membership");
    expect(homeNavPath("membership_head")).toBe("/membership");
  });
  it("education head gets only the education workspace, never the teacher's", () => {
    expect(keys("education_head")).toEqual(["e-home", "e-divisions", "e-teachers", "e-timetable", "e-attendance", "e-scores"]);
    expect(keys("education_head")).not.toContain("dashboard");
    expect(primaryNavFor("education_head").every((n) => n.key.startsWith("e-"))).toBe(true);
    expect(homeRouteForRole("education_head")).toBe("/$schoolSlug/education");
  });
});
