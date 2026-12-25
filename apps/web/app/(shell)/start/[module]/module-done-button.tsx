"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@smartboss/ui/components/button";
import { setModuleSetupAction } from "../actions";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

export function ModuleDoneButton({ code, done }: { code: string; done: boolean }) {
  const tx = useOfficeUiTx();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant={done ? "outline" : "primary"}
        disabled={pending}
        data-testid="module-done"
        onClick={() =>
          start(async () => {
            await setModuleSetupAction(code, !done);
            toast.success(done ? tx.raw("k348") : tx.raw("k349"));
          })
        }
      >
        {done ? tx.raw("k350") : tx.raw("k351")}
      </Button>
      {done && <span className="text-sm text-emerald-700">{tx.raw("k351")}</span>}
    </div>
  );
}
