import { expect, it, vi } from "vitest";
import { sameTick } from "@/lib/same-tick";

it("เรียกพร้อมกันยิงครั้งเดียวต่อคำถาม เลยจังหวะแล้วยิงใหม่", async () => {
  vi.useFakeTimers();
  const run = vi.fn(async (_url: string) => {});
  const call = sameTick(run);
  void call("a");
  void call("a");
  void call("b");
  expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(0);
  void call("a");
  expect(run).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});
