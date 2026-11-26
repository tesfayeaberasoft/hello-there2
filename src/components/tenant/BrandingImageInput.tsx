import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBrandingImage } from "@/hooks/use-branding-image";
import { compressBrandingImage } from "@/lib/branding-images";
import type { BrandingKind } from "@/lib/rules/branding";
import { t } from "@/i18n";

export function BrandingImageInput({ schoolId, kind, value, disabled, onChange, onBusy }: {
  schoolId: string; kind: BrandingKind; value: string; disabled: boolean;
  onChange: (value: string) => void; onBusy: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = useBrandingImage(schoolId, kind, value);
  const label = kind === "logo_url" ? t.tenant.logo : t.tenant.background;
  return <div className="space-y-2">
    <p className="text-sm font-medium">{label}</p>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="sr-only" aria-label={label} disabled={disabled || busy} onChange={async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      setBusy(true); onBusy(true); setError("");
      try { onChange(await compressBrandingImage(file, kind)); }
      catch (e) { setError(e instanceof Error ? e.message : t.tenant.imageFailed); }
      finally { setBusy(false); onBusy(false); }
    }} />
    <div className="flex items-center gap-3">
      {preview && <img src={preview} alt={label} className={kind === "logo_url" ? "h-20 w-20 shrink-0 rounded-md border bg-muted object-contain" : "h-20 w-28 shrink-0 rounded-md border bg-muted object-cover"} />}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          {busy ? t.tenant.processingImage : value ? t.tenant.changeImage : t.tenant.chooseImage}
        </Button>
        {value && <Button type="button" variant="ghost" size="icon" title={t.tenant.removeImage} aria-label={`${label} — ${t.tenant.removeImage}`} disabled={disabled || busy} onClick={() => { onChange(""); setError(""); }}><Trash2 className="h-4 w-4" /></Button>}
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}