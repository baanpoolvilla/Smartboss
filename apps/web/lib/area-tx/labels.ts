import labels from "@/messages/labels.en.json";
import mod2 from "@/messages/labels-mod2.en.json";

const LABELS = { ...mod2, ...labels } as Record<string, string>;

/** คำอังกฤษของป้ายค่าคงที่ · ไม่มีคำแปล = คงคำเดิม */
export function labelIn<T extends string | null | undefined>(text: T, en: boolean): T {
  return (en && text && Object.hasOwn(LABELS, text) ? LABELS[text] : text) as T;
}
