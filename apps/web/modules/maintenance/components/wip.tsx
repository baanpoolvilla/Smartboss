import { Card } from "@smartboss/ui/components/card";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";

/** Placeholder ระหว่างที่ยัง port ฟีเจอร์ในเฟสถัดไป */
export function Wip({
  title,
  description,
  phase,
}: {
  title: string;
  description?: string;
  phase: string;
}) {
  const tx = useHrUiTx();
  return (
    <div className="mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-(--ink)">{title}</h1>
        {description && (
          <p className="mt-1 text-sm text-(--ink-soft)">{description}</p>
        )}
      </header>
      <Card className="p-10 text-center">
        <p className="text-sm font-medium text-(--ink)">{tx.raw("k429")}{phase})
        </p>
        <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k430")}</p>
      </Card>
    </div>
  );
}
