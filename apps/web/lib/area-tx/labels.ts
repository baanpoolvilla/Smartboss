import labels from "@/messages/labels.en.json";

const LABELS = labels as Record<string, string>;

/** คำอังกฤษของป้ายค่าคงที่ · ไม่มีคำแปล = คงคำเดิม */
export function labelIn<T extends string | null | undefined>(text: T, en: boolean): T {
  return (en && text && Object.hasOwn(LABELS, text) ? LABELS[text] : text) as T;
}
