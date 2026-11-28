import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useDb } from "@/stores/db";
import { useCan } from "@/hooks/use-session";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel } from "@/components/common/Panel";
import { RequirePerm } from "@/components/common/RequirePerm";
import { EmptyState } from "@/components/common/EmptyState";
import { Field } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/common/AdaptiveDialog";
import { DEFAULT_TENANT_ID } from "@/lib/rules/tenant-data";
import { ordered } from "@/lib/rules/organization";
import { t } from "@/i18n";
import type { EducationalDivision, EducationalLevel, OrganizationChange } from "@/types/models";

const o = t.organization;
type Edit = { entity: "division"; record?: EducationalDivision } | { entity: "level"; divisionId: string; record?: EducationalLevel };

export function DivisionsPage() {
  const db = useDb();
  const manage = useCan("divisions.manage");
  const tenantId = db.tenantId ?? DEFAULT_TENANT_ID;
  const [showArchived, setShowArchived] = useState(false);
  const [edit, setEdit] = useState<Edit | null>(null);
  const apply = (change: OrganizationChange) => { const r = db.applyOrganizationChange(change); if (!r.ok) toast.error(r.error); return r.ok; };
  const divisions = ordered(db.divisions.filter(d => d.tenant_id === tenantId && (showArchived || !d.archived)));
  const move = <T extends EducationalDivision>(list: T[], i: number, dir: -1 | 1, entity: "division" | "level") => {
    const a = list[i], b = list[i + dir];
    if (!a || !b) return;
    const ao = a.order, bo = b.order === ao ? ao + dir : b.order;
    apply({ entity, record: { ...a, order: bo } } as OrganizationChange);
    apply({ entity, record: { ...b, order: ao } } as OrganizationChange);
  };
  const usage = (field: "division_id" | "level_id", id: string) => db.classes.filter(c => c[field] === id).length + db.students.filter(s => s[field] === id).length;
  const statusActions = (entity: "division" | "level", r: EducationalDivision | EducationalLevel) => manage && (
    <div className="flex flex-wrap gap-1">
      {!r.archived && <Button size="sm" variant="outline" className="tap" onClick={() => apply({ entity, record: { ...r, active: !r.active } } as OrganizationChange)}>{r.active ? o.deactivate : o.activate}</Button>}
      <Button size="sm" variant="outline" className="tap" title={o.archiveHint} onClick={() => apply({ entity, record: { ...r, archived: !r.archived } } as OrganizationChange)}>{r.archived ? o.restore : o.archive}</Button>
    </div>
  );
  return (
    <RequirePerm perm="divisions.view">
      <div className="min-w-0 space-y-4">
        <PageHeader title={o.divisions} description={o.archiveHint} actions={manage && <Button className="tap" onClick={() => setEdit({ entity: "division" })}><Plus className="h-4 w-4" />{o.addDivision}</Button>} />
        <label className="tap inline-flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />{o.archived}</label>
        {divisions.length === 0 && <EmptyState title={o.noLevels} hint={o.divisionsHint} />}
        {divisions.map((d, i) => {
          const levels = ordered(db.levels.filter(l => l.division_id === d.id && l.tenant_id === tenantId && (showArchived || !l.archived)));
          return (
            <Panel key={d.id} title={`${d.name}${d.archived ? ` · ${o.archived}` : !d.active ? ` · ${o.deactivate}` : ""}`} description={`${o.levels}: ${levels.length} · ${usage("division_id", d.id)}`}
              actions={manage && <div className="flex flex-wrap gap-1">
                <Button size="icon" variant="outline" className="tap" aria-label={o.up} disabled={i === 0} onClick={() => move(divisions, i, -1, "division")}><ArrowUp className="h-4 w-4" /></Button>
                <Button size="icon" variant="outline" className="tap" aria-label={o.down} disabled={i === divisions.length - 1} onClick={() => move(divisions, i, 1, "division")}><ArrowDown className="h-4 w-4" /></Button>
                <Button size="sm" variant="outline" className="tap" onClick={() => setEdit({ entity: "division", record: d })}>{t.actions.edit}</Button>
                {statusActions("division", d)}
              </div>}>
              {levels.length ? <ul className="space-y-2">{levels.map((l, j) => (
                <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border p-2 sm:flex sm:justify-between">
                  <span className="min-w-0 truncate font-medium">{l.name}{l.archived ? ` · ${o.archived}` : !l.active ? ` · ${o.deactivate}` : ""} <span className="text-xs text-muted-foreground">({usage("level_id", l.id)})</span></span>
                  {manage && <div className="flex shrink-0 flex-wrap gap-1">
                    <Button size="icon" variant="ghost" className="tap" aria-label={o.up} disabled={j === 0} onClick={() => move(levels, j, -1, "level")}><ArrowUp className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="tap" aria-label={o.down} disabled={j === levels.length - 1} onClick={() => move(levels, j, 1, "level")}><ArrowDown className="h-4 w-4" /></Button>
                    <Button size="sm" variant="outline" className="tap" onClick={() => setEdit({ entity: "level", divisionId: d.id, record: l })}>{t.actions.edit}</Button>
                    {statusActions("level", l)}
                  </div>}
                </li>))}</ul> : <p className="text-sm text-muted-foreground">{o.noLevels}</p>}
              {manage && !d.archived && <Button size="sm" variant="outline" className="tap mt-3" onClick={() => setEdit({ entity: "level", divisionId: d.id })}><Plus className="h-4 w-4" />{o.addLevel}</Button>}
            </Panel>
          );
        })}
        {edit && manage && <NameEditor edit={edit} tenantId={tenantId} onClose={() => setEdit(null)} onSave={apply} />}
      </div>
    </RequirePerm>
  );
}

function NameEditor({ edit, tenantId, onClose, onSave }: { edit: Edit; tenantId: string; onClose: () => void; onSave: (c: OrganizationChange) => boolean }) {
  const db = useDb();
  const [name, setName] = useState(edit.record?.name ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    let change: OrganizationChange;
    if (edit.entity === "division") {
      const order = edit.record?.order ?? Math.max(-1, ...db.divisions.map(d => d.order)) + 1;
      change = { entity: "division", record: { id: crypto.randomUUID(), active: true, archived: false, ...edit.record, tenant_id: tenantId, name, order } };
    } else {
      const order = edit.record?.order ?? Math.max(-1, ...db.levels.filter(l => l.division_id === edit.divisionId).map(l => l.order)) + 1;
      change = { entity: "level", record: { id: crypto.randomUUID(), active: true, archived: false, ...edit.record, division_id: edit.divisionId, tenant_id: tenantId, name, order } };
    }
    if (onSave(change)) { toast.success(t.toast.saved); onClose(); }
  };
  const title = edit.record ? edit.record.name : edit.entity === "division" ? o.addDivision : o.addLevel;
  return (
    <Dialog open onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100%-2rem)] max-w-md flex-col overflow-hidden">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{o.divisionsHint}</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-1">
          <Field label={edit.entity === "division" ? o.division : o.level} htmlFor="org-name"><Input id="org-name" className="tap" required value={name} onChange={e => setName(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2"><Button type="submit" className="tap">{t.actions.save}</Button><Button type="button" variant="outline" className="tap" onClick={onClose}>{t.actions.cancel}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
