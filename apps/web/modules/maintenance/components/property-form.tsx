import { SubmitButton } from "./submit-button";
import { Card } from "@smartboss/ui/components/card";
import { Input } from "@smartboss/ui/components/input";
import { getTx } from "@/lib/i18n-server";

export const selectClass =
  "flex h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-(--ink)">{label}</span>
      {children}
    </label>
  );
}

export interface PropertyDefaults {
  name?: string;
  caretakerId?: string | null;
  address?: string | null;
  ownerName?: string | null;
  ownerContact?: string | null;
  notes?: string | null;
  categoryId?: string | null;
}

export async function PropertyForm({
  action,
  caretakers,
  categories,
  defaults,
  submitLabel,
}: {
  action: (formData: FormData) => void | Promise<void>;
  caretakers: { id: string; name: string }[];
  /** หมวดที่บริษัทนี้สร้างไว้ — ว่างได้ (ยังไม่เคยสร้างหมวดเลย) */
  categories: { id: string; displayName: string }[];
  defaults?: PropertyDefaults;
  submitLabel: string;
}) {
  const tx = await getTx("maint");
  const d = defaults ?? {};
  return (
    <Card className="p-5">
      <form action={action} className="flex flex-col gap-4">
        <Field label={tx.raw("m830")}>
          <Input name="name" defaultValue={d.name ?? ""} required maxLength={200} />
        </Field>

        <Field label={tx.raw("m730")}>
          <select
            name="categoryId"
            defaultValue={d.categoryId ?? ""}
            className={selectClass}
          >
            <option value="">{tx.raw("m831")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </select>
          {categories.length === 0 && (
            <span className="text-xs text-(--ink-soft)">{tx.raw("m832")}</span>
          )}
        </Field>

        <Field label={tx.raw("m766")}>
          <select
            name="caretakerId"
            defaultValue={d.caretakerId ?? ""}
            className={selectClass}
          >
            <option value="">{tx.raw("m833")}</option>
            {caretakers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label={tx.raw("m768")}>
          <Input name="address" defaultValue={d.address ?? ""} />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={tx.raw("m834")}>
            <Input name="ownerName" defaultValue={d.ownerName ?? ""} />
          </Field>
          <Field label={tx.raw("m770")}>
            <Input name="ownerContact" defaultValue={d.ownerContact ?? ""} />
          </Field>
        </div>

        <Field label={tx.raw("m538")}>
          <textarea
            name="notes"
            defaultValue={d.notes ?? ""}
            rows={3}
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30"
          />
        </Field>

        <div className="flex gap-2 pt-1">
          <SubmitButton className="sm:w-40">{submitLabel}</SubmitButton>
        </div>
      </form>
    </Card>
  );
}
