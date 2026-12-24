"use client";

import { useWorkerUi } from "@/modules/daily_worker/components/use-worker-ui";
import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import { Input } from "@/modules/report_task/components/ui/input";
import { departments, users } from "@/modules/report_task/lib/directory";
import { useReportFeedStore, type ReportPostImage, type ReportPostSection } from "@/modules/report_task/store/report-feed-store";
import { useAttachmentSettingsStore } from "@/modules/report_task/store/attachment-settings-store";
import { canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import {
  BULLET_LINE_PREFIX,
  BULLET_MARKER,
  CHECKLIST_LINE_PREFIX,
  CHECKLIST_UNCHECKED,
  HORIZONTAL_RULE_LINE,
  QUOTE_MARKER,
  NUMBERED_LINE_PREFIX,
  bulletsTextToHtml,
  htmlEditorToBulletsText,
  numberedMarker,
  mentionSymbolFor,
  EVERYONE_MENTION_ID,
  CEO_MENTION_ID,
  type MentionType,
  mentionMenuHorizontal,
} from "@/modules/report_task/lib/report-feed-rich-text";
import { cn } from "@/modules/report_task/lib/utils";
import { AlbumPickerButton } from "@/modules/report_task/components/report-feed/album-picker-button";
import { TagPickerButton } from "@/modules/report_task/components/report-feed/tag-picker-button";
import { Bold, Building2, Code, Crown, Hash, Italic, List, ListIndentDecrease, ListIndentIncrease, ListOrdered, Minus, Redo2, RemoveFormatting, Square, Strikethrough, Table, TextQuote, TriangleAlert, Underline, Undo2, User, Users, X } from "lucide-react";
import { LinkInsertPopover } from "@/modules/report_task/components/report-feed/link-insert-popover";
import {
  TextColorButtons,
  TextStyleMenu,
  applyIndent,
  applyTextColor,
  applyTextSize,
  applyTextStyle,
} from "@/modules/report_task/components/report-feed/text-color-buttons";
import { ReportMediaThumb } from "@/modules/report_task/components/report-feed/report-media-thumb";
import { AttachMenu } from "@/modules/report_task/components/shared/attach-menu";
import { dropZoneProps, hasClipboardText } from "@/lib/annotate/annotate";
import { uploadReportMedia } from "@/modules/report_task/lib/image-resize";
import { toast } from "sonner";
import { uuid } from "@/modules/report_task/lib/uuid";
import { isCoarsePointer } from "@/modules/report_task/lib/device";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useReportFeedTx } from "@/lib/area-tx/report-feed";
interface MentionItem {
  type: MentionType;
  id: string;
  label: string;
  sublabel?: string;
}

/** MIME type a draggable room row (topic-sidebar.tsx) puts on the drag event so dropping it here inserts a room mention directly — same result as typing "@ห้องชื่อ" and picking it. */
export const DRAG_MENTION_TOPIC_MIME = "application/x-mention-topic";

export type DraftSection = ReportPostSection & { bulletsText: string };

export const newSection = (): DraftSection => ({
  id: `sec-${uuid()}`,
  heading: "",
  bullets: [],
  bulletsText: "",
});

type ActiveFormat = { bold: boolean; italic: boolean; underline: boolean; strike: boolean; code: boolean; list: "bullet" | "number" | "checklist" | null };
const NO_ACTIVE_FORMAT: ActiveFormat = { bold: false, italic: false, underline: false, strike: false, code: false, list: null };

/** Text of the editor content from its start up to the caret, via a cloned range — reuses the same line/br serializer as final storage. */
function textBeforeCaret(el: HTMLElement): string | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !el.contains(sel.getRangeAt(0).startContainer)) return null;
  const range = sel.getRangeAt(0);
  const preRange = document.createRange();
  preRange.selectNodeContents(el);
  preRange.setEnd(range.endContainer, range.endOffset);
  const wrapper = document.createElement("div");
  wrapper.appendChild(preRange.cloneContents());
  return htmlEditorToBulletsText(wrapper);
}

function currentLineListMatch(el: HTMLElement) {
  const before = textBeforeCaret(el);
  if (before === null) return { numberedMatch: null, bulletMatch: null, checklistMatch: null, currentLine: "" };
  const lines = before.split("\n");
  // split() คืนอย่างน้อยหนึ่งสมาชิกเสมอ แม้สตริงว่าง
  const currentLine = lines[lines.length - 1]!;
  const numberedMatch = currentLine.match(NUMBERED_LINE_PREFIX);
  const bulletMatch = !numberedMatch ? currentLine.match(BULLET_LINE_PREFIX) : null;
  const checklistMatch = !numberedMatch && !bulletMatch ? currentLine.match(CHECKLIST_LINE_PREFIX) : null;
  return { numberedMatch, bulletMatch, checklistMatch, currentLine };
}

export function ReportPostFields({
  topicId,
  title,
  onTitleChange,
  sections,
  onSectionsChange,
  images,
  onImagesChange,
  tagIds,
  onTagIdsChange,
  minImages,
  busy,
  onFilesSelected,
  onEnterSubmit,
}: {
  /** Which room's albums the whole-post album picker offers — see AlbumPickerButton. */
  topicId: string;
  title: string;
  onTitleChange: (v: string) => void;
  sections: DraftSection[];
  onSectionsChange: (v: DraftSection[]) => void;
  images: ReportPostImage[];
  onImagesChange: (v: ReportPostImage[]) => void;
  /** Curated ReportTag ids attached to this post — see TagPickerButton. */
  tagIds: string[];
  onTagIdsChange: (v: string[]) => void;
  /** Minimum photos required before this post can be submitted (0 = not required). */
  minImages: number;
  busy: boolean;
  onFilesSelected: (files: File[]) => void;
  /** ส่งมา = กด Enter ในช่องเนื้อหา/หัวข้อแล้ว "โพสต์เลย" · Shift+Enter = ขึ้นบรรทัดใหม่ (ต่อบูลเล็ตเหมือนเดิม)
   * เฉพาะคอม — มือถือไม่มี Shift บนแป้น Enter ยังขึ้นบรรทัดใหม่ตามเดิม · ไม่ส่ง (ฟอร์มแก้ไขโพสต์) = Enter ขึ้นบรรทัด */
  onEnterSubmit?: () => void;
}) {
  const tx = useReportFeedTx();
  const ceo = useCeoTitle();
  // คนงาน: placeholder/ปุ่มตามภาษาที่เลือก · คนอื่นไทยเหมือนเดิม
  const { t: wt } = useWorkerUi();
  const maxVideoMB = useAttachmentSettingsStore((s) => s.settings.maxVideoMB);
  const maxImages = useAttachmentSettingsStore((s) => s.settings.maxImagesPerReportPost);
  const editableRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [activeFormat, setActiveFormat] = useState<Record<string, ActiveFormat>>({});
  // The editor is uncontrolled: its DOM is the source of truth once mounted
  // (onInput pushes changes out to `sections`, but nothing pushes back in).
  // dangerouslySetInnerHTML still gets re-applied by React on every re-render
  // even when the __html string is unchanged from the last render — so the
  // initial content is set imperatively, once, via the ref callback instead,
  // which React never revisits.
  const initializedIds = useRef<Set<string>>(new Set());

  // Typing "@" opens a picker over people and departments; "#" opens a
  // separate one over rooms only — kept as two distinct triggers (not "@"
  // over all three) because a room kept showing up mixed into the people/
  // department list and read as out of place there ("ทำไมมีห้องโผล่มาด้วย
  // ...ถ้าพวกห้องต้องเป็น #รึป่าว"). A picked item is inserted as a
  // non-editable chip and stored as `@[label](type:id)` either way (see
  // report-feed-rich-text.tsx — the storage marker is always written with a
  // literal `@`, only the *displayed*/typed symbol differs by type via
  // `mentionSymbolFor`), so it round-trips through the plain-text bullet
  // storage the same way bold/links already do. Dragging a room straight
  // from the sidebar and dropping it here (see handleMentionDrop) inserts
  // the same chip without either round-trip.
  const topics = useReportFeedStore((s) => s.topics);
  // People filtered to who can actually see the room this post is going
  // into — same rule the member count/RoomMembersDialog use elsewhere,
  // otherwise this listed the whole company directory regardless of which
  // room was open ("ต้องแสดงเฉพาะคนที่อยู่ในห้องนั้นไหม"). Room mentions
  // (tagging a whole other topic) and department mentions stay unfiltered —
  // neither is scoped to who's already in this one room.
  const targetTopicVisibility = topics.find((t) => t.id === topicId)?.visibility;
  const personMentionCandidates = useMemo<MentionItem[]>(
    () => [
      // Pinned first — "@ทุกคน" only ever reaches whoever can actually see
      // *this* room (resolved dynamically at notify-time, not a fixed list
      // of ids captured here), never the whole company regardless of which
      // room the post is in ("แสดงให้คนที่เห็นในห้องนั้นๆเท่านั้น").
      { type: "everyone", id: EVERYONE_MENTION_ID, label: "ทุกคนในห้องนี้", sublabel: tx.raw("k1") },
      // @CEO — แจ้งเฉพาะคนที่ถือ role CEO และเห็นห้องนี้ (ไม่ต้องจำว่า CEO ชื่ออะไร) · ขึ้นเฉพาะเมื่อมี CEO ที่เห็นห้องนี้
      ...(users.some((u) => u.isCeo && canSeeReportTopic(targetTopicVisibility, u.id))
        ? [{ type: "role", id: CEO_MENTION_ID, label: ceo, sublabel: tx("k2", { p0: String(ceo) }) } as MentionItem]
        : []),
      ...users
        .filter((u) => canSeeReportTopic(targetTopicVisibility, u.id))
        .map((u): MentionItem => ({ type: "user", id: u.id, label: u.name, sublabel: u.role })),
      ...departments.map((d): MentionItem => ({ type: "dept", id: d.id, label: d.name, sublabel: tx.raw("k3") })),
    ],
    [targetTopicVisibility, tx]
  );
  const topicMentionCandidates = useMemo<MentionItem[]>(
    () => topics.map((t): MentionItem => ({ type: "topic", id: t.id, label: t.name, sublabel: tx.raw("k153") })),
    [topics, tx]
  );
  const [mentionMenu, setMentionMenu] = useState<{ sectionId: string; symbol: "@" | "#"; query: string; rect: DOMRect; containerTop: number; containerBottom: number; index: number } | null>(null);

  function mentionMatches(query: string, symbol: "@" | "#"): MentionItem[] {
    const q = query.trim().toLowerCase();
    const candidates = symbol === "#" ? topicMentionCandidates : personMentionCandidates;
    // No cap — the dropdown below is already its own scroll area (sized to
    // fit the composer, see nearestScrollableBounds), so a room with more
    // than 8 people used to just silently lose everyone past the 8th with
    // no way to scroll to them ("แท็กคนไม่ครบ").
    return q ? candidates.filter((m) => m.label.toLowerCase().includes(q)) : candidates;
  }

  /** Top/bottom edges of the nearest scrollable ancestor (the composer's own scroll area) — the dropdown must stay within these, not just the viewport edges, or it visually spills past the composer card into the page header above or the footer buttons below. */
  function nearestScrollableBounds(el: HTMLElement): { top: number; bottom: number } {
    let node: HTMLElement | null = el.parentElement;
    while (node) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (overflowY === "auto" || overflowY === "scroll") {
        const r = node.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      }
      node = node.parentElement;
    }
    return { top: 0, bottom: window.innerHeight };
  }

  /** An "@word" or "#word" ending exactly at the caret, in the same text node — good enough for the normal case of typing the trigger then a query with no interruption. */
  function detectMentionTrigger(el: HTMLElement): { symbol: "@" | "#"; query: string; rect: DOMRect; containerTop: number; containerBottom: number } | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !el.contains(sel.getRangeAt(0).startContainer)) return null;
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return null;
    const before = (node.textContent ?? "").slice(0, range.startOffset);
    const match = before.match(/(?:^|\s)([@#])([^\s@#]*)$/);
    if (!match) return null;
    const caretRange = range.cloneRange();
    const rect = caretRange.getClientRects()[0] ?? caretRange.getBoundingClientRect();
    const bounds = nearestScrollableBounds(el);
    return { symbol: match[1] as "@" | "#", query: match[2]!, rect, containerTop: bounds.top, containerBottom: bounds.bottom };
  }

  function syncMentionMenu(sectionId: string, el: HTMLElement) {
    const trigger = detectMentionTrigger(el);
    setMentionMenu(
      trigger
        ? { sectionId, symbol: trigger.symbol, query: trigger.query, rect: trigger.rect, containerTop: trigger.containerTop, containerBottom: trigger.containerBottom, index: 0 }
        : null
    );
  }

  function makeMentionChip(item: MentionItem): HTMLSpanElement {
    const chip = document.createElement("span");
    chip.className = "mention-chip inline-flex items-center rounded bg-[#5865f2]/15 text-[#4752c4] px-1 font-medium transition-colors hover:bg-[#5865f2] hover:text-white";
    chip.contentEditable = "false";
    chip.setAttribute("data-mention-type", item.type);
    chip.setAttribute("data-mention-id", item.id);
    chip.textContent = `${mentionSymbolFor(item.type)}${item.label}`;
    return chip;
  }

  function insertMention(sectionId: string, item: MentionItem) {
    const el = editableRefs.current[sectionId];
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return;
    const text = node.textContent ?? "";
    const before = text.slice(0, range.startOffset);
    const atIndex = before.lastIndexOf(mentionSymbolFor(item.type));
    if (atIndex === -1) return;
    const afterCaret = text.slice(range.startOffset);
    const parent = node.parentNode;
    if (!parent) return;

    const chip = makeMentionChip(item);
    // spaceNode below already supplies the single space after the chip —
    // don't also fall back to " " here or a mention typed at end-of-line
    // ends up with two spaces after it.
    const afterNode = document.createTextNode(afterCaret);
    const spaceNode = document.createTextNode(" ");
    parent.replaceChild(afterNode, node);
    parent.insertBefore(document.createTextNode(text.slice(0, atIndex)), afterNode);
    parent.insertBefore(chip, afterNode);
    parent.insertBefore(spaceNode, afterNode);

    const newRange = document.createRange();
    newRange.setStart(spaceNode, spaceNode.length);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);

    setMentionMenu(null);
    syncFromEditor(sectionId, el);
  }

  /**
   * A safety net for whoever types a candidate's full name by hand instead
   * of picking it from the dropdown (easy to do without noticing — the
   * plain "@ชื่อเต็ม" just sits there as ordinary text otherwise, looking
   * like a broken mention next to real chips). Runs on blur: walks the
   * editor's text nodes looking for a literal "@<candidate label>" and
   * swaps the first one found for a real chip, repeating until nothing more
   * matches. Longer labels are tried first so "ทีมพัฒนา (ตัวอย่าง)" wins
   * over a shorter name that happens to be a prefix of it.
   */
  function autoLinkifyMentions(sectionId: string, el: HTMLDivElement) {
    const sorted = [...personMentionCandidates, ...topicMentionCandidates].sort((a, b) => b.label.length - a.label.length);
    function replaceOne(node: Node): boolean {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent ?? "";
        for (const item of sorted) {
          const needle = `${mentionSymbolFor(item.type)}${item.label}`;
          const idx = text.indexOf(needle);
          if (idx === -1) continue;
          const parent = node.parentNode;
          if (!parent) continue;
          const afterNode = document.createTextNode(text.slice(idx + needle.length));
          parent.replaceChild(afterNode, node);
          parent.insertBefore(document.createTextNode(text.slice(0, idx)), afterNode);
          parent.insertBefore(makeMentionChip(item), afterNode);
          return true;
        }
        return false;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      if ((node as HTMLElement).classList?.contains("mention-chip")) return false; // already a chip, don't re-scan its own "@label" text
      for (const child of Array.from(node.childNodes)) {
        if (replaceOne(child)) return true;
      }
      return false;
    }
    let changed = false;
    while (replaceOne(el)) changed = true;
    if (changed) syncFromEditor(sectionId, el);
  }

  function handleMentionDragOver(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes(DRAG_MENTION_TOPIC_MIME)) return; // leave normal text/file drag-drop alone
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }

  // Dragging a room straight from the sidebar and dropping it into the
  // editor inserts the same mention chip typing "#ห้องชื่อ" and picking it
  // would — no keyboard round-trip needed for the common "tag this room" case.
  function handleMentionDrop(sectionId: string, e: DragEvent<HTMLDivElement>) {
    const raw = e.dataTransfer.getData(DRAG_MENTION_TOPIC_MIME);
    if (!raw) return;
    e.preventDefault();
    const el = editableRefs.current[sectionId];
    if (!el) return;
    let item: MentionItem;
    try {
      const parsed = JSON.parse(raw) as { id: string; name: string };
      item = { type: "topic", id: parsed.id, label: parsed.name };
    } catch {
      return;
    }

    el.focus();
    const docWithCaretApis = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = docWithCaretApis.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null;
    if (!range) {
      const pos = docWithCaretApis.caretPositionFromPoint?.(e.clientX, e.clientY);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || !el.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }

    const chip = makeMentionChip(item);
    const spaceNode = document.createTextNode(" ");
    const frag = document.createDocumentFragment();
    frag.appendChild(chip);
    frag.appendChild(spaceNode);
    range.deleteContents();
    range.insertNode(frag);

    const newRange = document.createRange();
    newRange.setStartAfter(spaceNode);
    newRange.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(newRange);

    syncFromEditor(sectionId, el);
  }

  // Pasting a screenshot/copied image (Ctrl+V) used to fall through to the
  // browser's own default paste behavior — it inserts a real inline <img>
  // (base64 data URL) right into the contentEditable, which visibly showed
  // up while composing, but htmlEditorToBulletsText (see report-feed-rich-
  // text.tsx's collectLines) has no case for <img> at all, so serializing
  // the post to bulletsText silently dropped it — the image was there the
  // whole time you were looking at it, then vanished the moment you posted
  // ("ตอนจะโพสมีรูปขึ้นนะ" / โพสต์แล้วรูปไม่มา). Images live in the separate
  // `images` array (uploaded via the "แนบรูป/คลิป" button), never inline in
  // the rich text, so a pasted image needs to go through that same upload
  // path instead of landing in the DOM at all.
  // Chrome's default paste wraps each pasted line in its own <div>, with no
  // hanging indent — a long pasted bullet line wraps back to the div's own
  // left edge instead of hanging under its marker's text ("พอวางแล้วมันไม่
  // ตรง ข้างหน้าคำมันเด้ง"). Routing the pasted text through the same
  // bulletsTextToHtml used for the composer's initial load gives it the
  // same <br>-joined, hanging-indent-wrapped structure typing produces,
  // instead of the browser's own unstyled per-line divs.
  function handleTextPaste(sectionId: string, e: React.ClipboardEvent<HTMLDivElement>) {
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const el = editableRefs.current[sectionId];
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();

    const container = document.createElement("div");
    container.innerHTML = bulletsTextToHtml(text);
    const frag = document.createDocumentFragment();
    let lastNode: ChildNode | null = null;
    while (container.firstChild) {
      lastNode = frag.appendChild(container.firstChild);
    }
    range.insertNode(frag);
    if (lastNode) {
      range.setStartAfter(lastNode);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    syncFromEditor(sectionId, el);
  }

  async function handleImagePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    const item = Array.from(e.clipboardData.items).find((it) => it.kind === "file" && it.type.startsWith("image/"));
    if (!item) return; // no pasted image — let default paste (text, a pasted link) proceed as before
    e.preventDefault();
    const file = item.getAsFile();
    if (!file) return;
    if (images.length >= maxImages) {
      toast.error(tx("k172", { p0: String(maxImages) }));
      return;
    }
    try {
      const media = await uploadReportMedia(file);
      onImagesChange([...images, { id: `img-${uuid()}`, url: media.url, name: file.name || "pasted-image.png", mime: media.mime, thumbUrl: media.thumbUrl ?? undefined }]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx.raw("k13"));
    }
  }

  function updateSection(id: string, patch: Partial<{ heading: string; bulletsText: string }>) {
    onSectionsChange(sections.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function syncFromEditor(sectionId: string, el: HTMLDivElement) {
    updateSection(sectionId, { bulletsText: htmlEditorToBulletsText(el) });
    syncActiveFormat(sectionId, el);
    syncMentionMenu(sectionId, el);
  }

  // Keeps the toolbar buttons highlighted for whatever formatting is live at
  // the caret — native queryCommandState for bold/italic/underline, and our
  // own line-prefix check for the list buttons (no execCommand equivalent).
  function syncActiveFormat(sectionId: string, el: HTMLDivElement) {
    const { numberedMatch, bulletMatch, checklistMatch } = currentLineListMatch(el);
    setActiveFormat((prev) => ({
      ...prev,
      [sectionId]: {
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strike: document.queryCommandState("strikeThrough"),
        code: !!window.getSelection()?.anchorNode?.parentElement?.closest("code"),
        list: numberedMatch ? "number" : bulletMatch ? "bullet" : checklistMatch ? "checklist" : null,
      },
    }));
  }

  // Preserves the current selection through the toolbar button click — a
  // plain click blurs the editor (and drops the selection) before onClick fires.
  function preserveSelection(e: MouseEvent) {
    e.preventDefault();
  }

  function exec(sectionId: string, command: string, value?: string) {
    const el = editableRefs.current[sectionId];
    if (!el) return;
    el.focus();
    document.execCommand(command, false, value);
    syncFromEditor(sectionId, el);
  }

  function colorize(sectionId: string, kind: "c" | "h", hex: string | null) {
    const el = editableRefs.current[sectionId];
    if (!el) return;
    applyTextColor(el, kind, hex);
    syncFromEditor(sectionId, el);
  }

  /** ปุ่มจัดรูปแบบเพิ่มเติมแบบ Teams (31/10/2569) — ทุกปุ่มทำกับช่องพิมพ์ตรง ๆ แล้วอ่านกลับเป็นข้อความเก็บ */
  function withEditor(sectionId: string, run: (el: HTMLDivElement) => void) {
    const el = editableRefs.current[sectionId];
    if (!el) return;
    run(el);
    syncFromEditor(sectionId, el);
  }

  function toggleCode(sectionId: string) {
    const el = editableRefs.current[sectionId];
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    const selectedText = sel?.toString();
    document.execCommand("insertHTML", false, `<code>${selectedText || tx.raw("k173")}</code>`);
    syncFromEditor(sectionId, el);
  }

  // Bullet/number/hr/table insert buttons should start their own line, not
  // splice into whatever text the caret happens to be sitting inside. Fully
  // manual Range insertion (no execCommand) — chaining a Range setup with a
  // separate execCommand call doesn't reliably land at the position the
  // Range was just moved to (same issue the Enter handler hit).
  function insertSnippet(sectionId: string, snippet: string) {
    const el = editableRefs.current[sectionId];
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();

    const { currentLine } = currentLineListMatch(el);
    if (currentLine !== "") {
      const leadingBr = document.createElement("br");
      range.insertNode(leadingBr);
      range.setStartAfter(leadingBr);
      range.collapse(true);
    }

    for (const [i, line] of snippet.split("\n").entries()) {
      if (i > 0) {
        const br = document.createElement("br");
        range.insertNode(br);
        range.setStartAfter(br);
        range.collapse(true);
      }
      const textNode = document.createTextNode(line);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
    }

    sel.removeAllRanges();
    sel.addRange(range);
    syncFromEditor(sectionId, el);
  }

  function insertNumberedLine(sectionId: string) {
    const el = editableRefs.current[sectionId];
    if (!el) return;
    const { numberedMatch } = currentLineListMatch(el);
    const n = numberedMatch ? parseInt(numberedMatch[1]!, 10) + 1 : 1;
    insertSnippet(sectionId, numberedMarker(n));
  }

  // A bare http(s) URL is all renderRichBulletText needs to linkify a
  // bullet — no separate marker syntax, so pasting/typing one directly
  // works the same as clicking this button.
  function insertLink(sectionId: string, url: string) {
    insertSnippet(sectionId, url);
  }

  /** The <br> immediately before the caret, or null if the caret is on the editor's first line. */
  function lastBrBeforeCaret(el: HTMLDivElement, caretRange: Range): HTMLElement | null {
    let last: HTMLElement | null = null;
    for (const br of Array.from(el.querySelectorAll("br"))) {
      const brRange = document.createRange();
      brRange.selectNode(br);
      // brRange's end at-or-before the caret's start means this <br> precedes the caret.
      if (brRange.compareBoundaryPoints(Range.END_TO_START, caretRange) <= 0) {
        last = br;
      } else {
        break;
      }
    }
    return last;
  }

  /**
   * Always inserts an explicit <br> (never lets the browser wrap lines in
   * <div>, which varies by browser) — continuing a bulleted/numbered line
   * with the next marker when the caret sits on one, same as Word/Teams.
   * Pressing Enter on an EMPTY list line exits the list instead of piling up
   * more empty markers — same as Word/Teams: it clears that line's marker
   * rather than starting a new one below it.
   * Uses direct Range manipulation rather than chained execCommand calls:
   * execCommand doesn't reliably leave the caret positioned for a second
   * call to build on, and insertHTML collapses the trailing space "N. " needs.
   */
  function handleEditorKeyDown(sectionId: string, e: KeyboardEvent<HTMLDivElement>) {
    if (mentionMenu?.sectionId === sectionId) {
      const matches = mentionMatches(mentionMenu.query, mentionMenu.symbol);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionMenu({ ...mentionMenu, index: matches.length === 0 ? 0 : (mentionMenu.index + 1) % matches.length });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionMenu({ ...mentionMenu, index: matches.length === 0 ? 0 : (mentionMenu.index - 1 + matches.length) % matches.length });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const picked = matches[mentionMenu.index];
        if (picked) insertMention(sectionId, picked);
        else setMentionMenu(null);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionMenu(null);
        return;
      }
    }

    if (e.key !== "Enter") return;
    // กำลังเลือกคำของแป้นภาษา (IME) — Enter คือยืนยันคำ ไม่ใช่โพสต์/ขึ้นบรรทัด
    if (e.nativeEvent.isComposing) return;
    const enterPosts = !!onEnterSubmit && !isCoarsePointer();
    if (enterPosts && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onEnterSubmit!();
      return;
    }
    // ไม่ได้ตั้งให้ Enter โพสต์: Shift+Enter ปล่อยให้เบราว์เซอร์ขึ้นบรรทัดเองแบบเดิม
    if (!enterPosts && e.shiftKey) return;
    e.preventDefault();
    const el = e.currentTarget;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);

    // A non-collapsed selection (the user dragged across text, possibly
    // spanning several list lines) must be deleted BEFORE deciding whether
    // to continue a list — deciding first, from the selection's end, then
    // deleting the whole selection anyway just left the leftover marker
    // with none of the selected content ever surviving.
    if (!range.collapsed) {
      range.deleteContents();
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    const { numberedMatch, bulletMatch, checklistMatch, currentLine } = currentLineListMatch(el);
    const match = numberedMatch ?? bulletMatch ?? checklistMatch;

    if (match && currentLine.trim() === match[0]!.trim()) {
      // Empty list line — clear its marker instead of continuing the list.
      const lineStart = document.createRange();
      const priorBr = lastBrBeforeCaret(el, range);
      if (priorBr) lineStart.setStartAfter(priorBr);
      else lineStart.setStart(el, 0);
      lineStart.setEnd(range.startContainer, range.startOffset);
      lineStart.deleteContents();
      sel.removeAllRanges();
      sel.addRange(lineStart);
      syncFromEditor(sectionId, el);
      return;
    }

    const prefix = numberedMatch
      ? numberedMarker(parseInt(numberedMatch[1]!, 10) + 1)
      : bulletMatch
        ? BULLET_MARKER
        : checklistMatch
          ? CHECKLIST_UNCHECKED
          : "";
    range.deleteContents();
    const br = document.createElement("br");
    range.insertNode(br);
    range.setStartAfter(br);
    // <br> ตัวสุดท้ายของกล่องเบราว์เซอร์ไม่วาดเป็นบรรทัดใหม่ — ขึ้นบรรทัดตอนอยู่ท้ายข้อความเลยต้องกด 2 ครั้ง
    // แล้วพอพิมพ์ต่อก็ได้บรรทัดว่างเกินมา 1 บรรทัด ("Shift+Enter ต้องกด 2 ครั้ง บางทีกระโดดข้าม" 13/12/2569)
    // ท้ายกล่องจึงวาง <br> สำรองไว้อีกตัวให้บรรทัดใหม่โผล่ทันที (บรรทัดว่างท้ายสุดถูกตัดตอนโพสต์อยู่แล้ว)
    if (!prefix) {
      const rest = document.createRange();
      rest.setStartAfter(br);
      rest.setEnd(el, el.childNodes.length);
      const tail = rest.cloneContents();
      if (!tail.textContent && !tail.querySelector("br, img")) {
        rest.collapse(false);
        rest.insertNode(document.createElement("br"));
      }
    }
    if (prefix) {
      const textNode = document.createTextNode(prefix);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
    }
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    syncFromEditor(sectionId, el);
  }

  return (
    // ลากไฟล์มาวางตรงไหนของฟอร์มก็ได้ (ลากห้องมาแท็กยังทำงานแยกในช่องเนื้อหา — ตัวนั้นไม่ยุ่งกับไฟล์)
    <div
      className="space-y-3"
      {...dropZoneProps((files) => onFilesSelected(files))}
      // วางรูปตอนเคอร์เซอร์อยู่ช่องหัวข้อ (หรือช่องอื่นในฟอร์ม) ก็แนบได้ — เดิมรับเฉพาะตอนอยู่ในช่องเนื้อหา
      // วางที่อื่นแล้วเงียบ ไม่มีอะไรเกิดขึ้น · ช่องเนื้อหาจัดการเองแล้ว (defaultPrevented) ไม่ทำซ้ำ
      onPaste={(e) => {
        if (e.defaultPrevented || hasClipboardText(e.clipboardData)) return;
        if (Array.from(e.clipboardData.items).some((it) => it.kind === "file" && it.type.startsWith("image/"))) {
          void handleImagePaste(e);
        }
      }}
    >
      <Input
        aria-label={wt("reportTitle")}
        placeholder={wt("reportTitlePh")}
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !onEnterSubmit || isCoarsePointer()) return;
          e.preventDefault();
          onEnterSubmit();
        }}
        className="font-medium"
      />

      <TagPickerButton tagIds={tagIds} onChange={onTagIdsChange} />

      <div className="space-y-3">
        {/* react-hooks/refs (React Compiler's ref-in-render check) flags this
            map body, but every `.current` read below happens inside a ref
            callback or an event handler (exec/toggleCode/insertSnippet/
            insertMention/etc.) — the pattern React's own docs call safe.
            Verified: an isolated repro of the same ref-callback pattern alone
            doesn't trip the rule, and stripping the mention feature's JSX/
            hook usage one piece at a time didn't clear it either — this is
            the rule hitting a complexity ceiling on an already ref-heavy
            uncontrolled editor, not a real stale-closure bug (confirmed
            working correctly in the browser). */}
        {/* eslint-disable-next-line react-hooks/refs */}
        {sections.map((s, i) => {
          const fmt = activeFormat[s.id] ?? NO_ACTIVE_FORMAT;
          const toolbarBtn = (active: boolean) =>
            cn(
              "h-5 w-5 flex items-center justify-center rounded",
              active ? "bg-[var(--ink)] text-white" : "text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]"
            );
          return (
            <div key={s.id} className="rounded-lg border border-[var(--line)] p-2.5 space-y-2">
              {/* sticky — โพสต์ยาวเลื่อนลงไปแก้ท้ายๆ แถบจัดรูปแบบยังตามมาอยู่บนสุด ไม่ต้องเลื่อนกลับขึ้นไป */}
              <div className="sticky top-[var(--sticky-top,0px)] z-10 -mx-2.5 -mt-2.5 flex flex-wrap items-center gap-0.5 rounded-t-lg bg-white px-2.5 pt-2.5 pb-1.5">
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "bold")} className={toolbarBtn(fmt.bold)} aria-label={tx.raw("k76")} title={tx.raw("k76")}>
                  <Bold className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "italic")} className={toolbarBtn(fmt.italic)} aria-label={tx.raw("k77")} title={tx.raw("k77")}>
                  <Italic className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "underline")} className={toolbarBtn(fmt.underline)} aria-label={tx.raw("k78")} title={tx.raw("k78")}>
                  <Underline className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "strikeThrough")} className={toolbarBtn(fmt.strike)} aria-label={tx.raw("k79")} title={tx.raw("k79")}>
                  <Strikethrough className="h-3 w-3" />
                </button>
                <TextColorButtons
                  buttonClassName={toolbarBtn(false)}
                  onColor={(hex) => colorize(s.id, "c", hex)}
                  onHighlight={(hex) => colorize(s.id, "h", hex)}
                />
                <TextStyleMenu
                  buttonClassName={toolbarBtn(false)}
                  onStyle={(style) => withEditor(s.id, (el) => applyTextStyle(el, style))}
                  onSize={(size) => withEditor(s.id, (el) => applyTextSize(el, size))}
                />
                <span className="w-px h-4 bg-[var(--line)] mx-0.5" />
                <button
                  type="button"
                  onMouseDown={preserveSelection}
                  onClick={() => insertSnippet(s.id, BULLET_MARKER)}
                  className={toolbarBtn(fmt.list === "bullet")}
                  aria-label={tx.raw("k174")}
                  title={tx.raw("k174")}
                >
                  <List className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={preserveSelection}
                  onClick={() => insertNumberedLine(s.id)}
                  className={toolbarBtn(fmt.list === "number")}
                  aria-label={tx.raw("k175")}
                  title={tx.raw("k175")}
                >
                  <ListOrdered className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={preserveSelection}
                  onClick={() => insertSnippet(s.id, CHECKLIST_UNCHECKED)}
                  className={toolbarBtn(fmt.list === "checklist")}
                  aria-label={tx.raw("k176")}
                  title={tx.raw("k176")}
                >
                  <Square className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => withEditor(s.id, (el) => applyIndent(el, "out"))} className={toolbarBtn(false)} aria-label={tx.raw("k177")} title={tx.raw("k177")}>
                  <ListIndentDecrease className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => withEditor(s.id, (el) => applyIndent(el, "in"))} className={toolbarBtn(false)} aria-label={tx.raw("k178")} title={tx.raw("k178")}>
                  <ListIndentIncrease className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => insertSnippet(s.id, QUOTE_MARKER)} className={toolbarBtn(false)} aria-label={tx.raw("k179")} title={tx.raw("k179")}>
                  <TextQuote className="h-3 w-3" />
                </button>
                <span className="w-px h-4 bg-[var(--line)] mx-0.5" />
                <button type="button" onMouseDown={preserveSelection} onClick={() => toggleCode(s.id)} className={toolbarBtn(fmt.code)} aria-label={tx.raw("k180")} title={tx.raw("k180")}>
                  <Code className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={preserveSelection}
                  onClick={() => insertSnippet(s.id, HORIZONTAL_RULE_LINE)}
                  className={toolbarBtn(false)}
                  aria-label={tx.raw("k181")}
                  title={tx.raw("k181")}
                >
                  <Minus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={preserveSelection}
                  onClick={() => insertSnippet(s.id, tx.raw("k182"))}
                  className={toolbarBtn(false)}
                  aria-label={tx.raw("k183")}
                  title={tx.raw("k183")}
                >
                  <Table className="h-3 w-3" />
                </button>
                <LinkInsertPopover onInsert={(url) => insertLink(s.id, url)} className={toolbarBtn(false)} />
                <span className="w-px h-4 bg-[var(--line)] mx-0.5" />
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "removeFormat")} className={toolbarBtn(false)} aria-label={tx.raw("k184")} title={tx.raw("k185")}>
                  <RemoveFormatting className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "undo")} className={toolbarBtn(false)} aria-label={tx.raw("k186")} title={tx.raw("k187")}>
                  <Undo2 className="h-3 w-3" />
                </button>
                <button type="button" onMouseDown={preserveSelection} onClick={() => exec(s.id, "redo")} className={toolbarBtn(false)} aria-label={tx.raw("k188")} title={tx.raw("k189")}>
                  <Redo2 className="h-3 w-3" />
                </button>
              </div>
              <div
                ref={(el) => {
                  editableRefs.current[s.id] = el;
                  if (el && !initializedIds.current.has(s.id)) {
                    el.innerHTML = bulletsTextToHtml(s.bulletsText);
                    initializedIds.current.add(s.id);
                  }
                }}
                data-tour={i === 0 ? "composer-textbox" : undefined}
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-label={s.heading ? tx("k190", { p0: String(s.heading) }) : tx.raw("k191")}
                data-placeholder={wt("reportBodyPh")}
                onInput={(e) => syncFromEditor(s.id, e.currentTarget)}
                onKeyDown={(e) => handleEditorKeyDown(s.id, e)}
                onKeyUp={(e) => syncActiveFormat(s.id, e.currentTarget)}
                onMouseUp={(e) => syncActiveFormat(s.id, e.currentTarget)}
                onBlur={(e) => autoLinkifyMentions(s.id, e.currentTarget)}
                onPaste={(e) => {
                  // ตารางจาก Excel / ข้อความจาก Word มีรูปติดมาด้วย — มีข้อความ = วางเป็นข้อความ
                  if (!hasClipboardText(e.clipboardData) && Array.from(e.clipboardData.items).some((it) => it.kind === "file" && it.type.startsWith("image/"))) {
                    handleImagePaste(e);
                  } else {
                    handleTextPaste(s.id, e);
                  }
                }}
                onDragOver={handleMentionDragOver}
                onDrop={(e) => handleMentionDrop(s.id, e)}
                className="min-h-16 w-full whitespace-pre-wrap break-words rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground"
              />
              {mentionMenu?.sectionId === s.id && (() => {
                const matches = mentionMatches(mentionMenu.query, mentionMenu.symbol);
                // Prefer opening below the caret, but flip above it whenever
                // there isn't enough room before the composer's own scroll
                // area ends — otherwise the dropdown visually spills past
                // the composer card into its footer buttons underneath.
                const spaceBelow = mentionMenu.containerBottom - mentionMenu.rect.bottom - 8;
                const spaceAbove = mentionMenu.rect.top - mentionMenu.containerTop - 8;
                const openAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
                const maxHeight = Math.max(120, Math.min(224, openAbove ? spaceAbove : spaceBelow));
                return (
                  <div
                    style={{
                      position: "fixed",
                      ...mentionMenuHorizontal(mentionMenu.rect.left),
                      maxHeight,
                      ...(openAbove
                        ? { bottom: window.innerHeight - mentionMenu.rect.top + 4 }
                        : { top: mentionMenu.rect.bottom + 4 }),
                    }}
                    data-keep-keyboard
                      onMouseDown={(e) => e.preventDefault()}
                      className="z-50 rounded-lg border border-[var(--line)] bg-white shadow-lg py-1 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
                  >
                    {matches.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-[var(--ink-soft)]">{tx.raw("k75")}{mentionMenu.query}&quot;</p>
                    ) : (
                      matches.map((item, i) => {
                        const Icon = item.type === "user" ? User : item.type === "topic" ? Hash : item.type === "everyone" ? Users : item.type === "role" ? Crown : Building2;
                        return (
                          <button
                            key={`${item.type}-${item.id}`}
                            type="button"
                            onMouseDown={preserveSelection}
                            onClick={() => insertMention(s.id, item)}
                            className={cn(
                              "w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-sm",
                              i === mentionMenu.index ? "bg-[var(--bg-soft)]" : "hover:bg-[var(--bg-soft)]"
                            )}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)]" />
                            <span className="truncate flex-1">{item.label}</span>
                            {item.sublabel && <span className="text-[11px] text-[var(--ink-soft)] shrink-0">{item.sublabel}</span>}
                          </button>
                        );
                      })
                    )}
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>

      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((img) => (
            <div key={img.id} className="relative h-16 w-16 rounded-lg overflow-hidden border border-[var(--line)]">
              <ReportMediaThumb media={img} fileChipVariant="compact" className="h-full w-full object-cover" />
              <button
                onClick={() => onImagesChange(images.filter((x) => x.id !== img.id))}
                className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
                aria-label={tx("k71", { p0: String(img.name) })}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {images.length < minImages && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--chart-red)] bg-[var(--chart-red)]/10 rounded-md px-2.5 py-1.5">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" />{tx.raw("k192")}{minImages}{tx.raw("k193")}{images.length})
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <span title={tx("k194", { p0: String(maxVideoMB) })}>
          <AttachMenu
            onFiles={onFilesSelected}
            disabled={busy || images.length >= maxImages}
            label={busy ? wt("attaching") : wt("attachFile")}
            className="h-8 pointer-coarse:min-h-11 rounded-md border border-input px-3 gap-1.5 text-sm shadow-xs disabled:pointer-events-none disabled:opacity-50 hover:bg-accent hover:text-accent-foreground"
          />
        </span>
        {/* One album choice for every photo in this post at once — not a
            per-image decision. Only makes sense once something's attached,
            and applies to whatever's attached *right now*; adding more
            photos afterward doesn't retroactively grab this pick, so
            re-tap it if you add photos after choosing. */}
        {images.length > 0 && (
          <AlbumPickerButton
            topicId={topicId}
            imageName={tx.raw("k195")}
            albumId={images.every((img) => img.albumId === images[0]!.albumId) ? images[0]!.albumId : undefined}
            onChange={(albumId) => onImagesChange(images.map((img) => ({ ...img, albumId })))}
            variant="inline"
          />
        )}
      </div>
    </div>
  );
}
