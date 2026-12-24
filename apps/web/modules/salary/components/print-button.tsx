"use client";

import { Printer } from "lucide-react";

import { outline } from "./ui";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

export function PrintButton() {
  const tx = usePayUiTx();
  return (
    <button type="button" className={outline} onClick={() => window.print()}>
      <Printer className="h-4 w-4" aria-hidden="true" />{tx.raw("k27")}</button>
  );
}
