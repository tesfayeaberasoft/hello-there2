import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
describe("mobile UI refinements", () => {
  it("active bottom nav colors icon and label orange together", () => {
    const s = read("src/components/layout/AppShell.tsx");
    expect(s).toContain('active ? "font-semibold text-brand-deep"');
    expect(s).toContain('active ? "bg-accent text-brand-deep ring-1 ring-brand/30"');
  });
  it.each(["src/routes/_authenticated/dashboard.tsx", "src/components/finance/FinancePage.tsx", "src/features/historical-data/components/HistoricalDashboard.tsx"])("charts in %s hide on phones only", (f) => {
    expect(read(f)).toMatch(/data-chart-section className="hidden[^"]*md:(block|grid)/);
  });
});
