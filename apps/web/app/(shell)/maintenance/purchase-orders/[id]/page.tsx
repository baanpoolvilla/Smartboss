import Link from "next/link";
import { PoRemovablePhotos } from "@/modules/maintenance/components/po-removable-photos";
import { PoCommentItem } from "@/modules/maintenance/components/po-comment-item";
import { redirect, notFound } from "next/navigation";
import {
  ClipboardList,
  Home as HomeIcon,
  UserCog,
  AlertTriangle,
  ShoppingBag,
  FileEdit,
  Truck,
  Package,
  PackageCheck,
  Info,
} from "lucide-react";
import { requireOrg, hasPermission, isSuperAdmin, canViewAll } from "@smartboss/auth";
import { poDueAccess } from "@/modules/maintenance/lib/due-request-access";
import { Card } from "@smartboss/ui/components/card";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import {
  getPurchaseOrder,
  listPoComments,
} from "@/modules/maintenance/data/purchase-orders";
import { PoMetaEditor } from "@/modules/maintenance/components/po-meta-editor";
import { getProperty, listProperties } from "@/modules/maintenance/data/properties";
import { getWorkOrder } from "@/modules/maintenance/data/work-orders";
import { listOrgUsers, userNameMap } from "@/modules/maintenance/data/users";
import { poItemsFromJson, poStatusMeta } from "@/modules/maintenance/lib/po";
import { fmtThaiDate, fmtThaiDateTime } from "@/modules/maintenance/lib/format";
import { ROLE_LABEL_TH } from "@/modules/maintenance/lib/roles";
import { SectionCard } from "@/modules/maintenance/components/ui";
import { PhotoStrip } from "@/modules/maintenance/components/photos";
import { CommentDeleteButton } from "@/modules/maintenance/components/comment-delete-button";
import {
  CommentComposer,
  DeleteButton,
} from "@/modules/maintenance/components/work-order-detail-actions";
import {
  ApproveNormalButton,
  ApproveEmergencyButton,
  ConfirmOrderButton,
  ReceiveButton,
  SelfReceiveButton,
  RejectButton,
  CancelOrderedButton,
  ReturnLinkButton,
} from "@/modules/maintenance/components/po-actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { MarkReadOnView } from "@/modules/notifications/mark-read-on-view";
import {
  approveNormalAction,
  approveEmergencyAction,
  confirmOrderAction,
  receiveAction,
  selfReceiveAction,
  rejectAction,
  cancelOrderedAction,
  addPoCommentAction,
  deletePoCommentAction,
  editPoCommentAction,
  deletePoAction,
  updatePoItemsAction,
  updateOrderedItemsAction,
  updatePoMetaAction,
  removePoImageAction,
  addPoImagesAction,
} from "../actions";
import { PoItemsEditButton } from "@/modules/maintenance/components/po-items-editor";
import { ceoTitle } from "@/lib/ceo-title";
import { prisma } from "@smartboss/database";
import { PoDuePanel, PoInspectPanel } from "@/modules/maintenance/components/po-stage-panel";
import { DEFAULT_PO_STAGE_DAYS, bangkokDayOf, poDueAt, poDueRequestOf, poResponsibleId } from "@/modules/report_task/lib/po-board";
import { MentionText } from "@/modules/maintenance/components/mention-text";
import { orgMentionPeople } from "@/modules/maintenance/data/wo-mentions";

function TimelineRow({
  icon,
  color,
  label,
  who,
  when,
}: {
  icon: React.ReactNode;
  color: string;
  label: string;
  who: string;
  when: Date;
}) {
  return (
    <div className="flex items-start gap-2 pb-2 text-sm">
      <span style={{ color }}>{icon}</span>
      <p className="min-w-0">
        <span style={{ color, fontWeight: 600 }}>{label}: </span>
        <span className="text-(--ink)">{who}</span>
        <span className="text-(--ink-soft)"> • {fmtThaiDate(when)}</span>
      </p>
    </div>
  );
}

export default async function PoDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; wo?: string }>;
}) {
  const ceo = await ceoTitle();
  const { id } = await params;
  // เปิดมาจากการ์ดบนบอร์ดงาน (?from=tasks — maintenance-card.tsx) = ปุ่มย้อนกลับพากลับบอร์ดงาน
  const sp = await searchParams;
  const fromTasks = sp.from === "tasks";
  // เปิดจากรายการ PR/PO ในหน้าใบงาน (?wo=) → ปุ่มย้อนกลับพากลับใบงานนั้น ไม่ใช่หน้ารวม PR/PO
  const fromWo = sp.wo && /^[\w-]+$/.test(sp.wo) ? sp.wo : null;
  const backHref = fromWo
    ? `/maintenance/work-orders/${fromWo}${fromTasks ? "?from=tasks" : ""}`
    : fromTasks
      ? "/report-task/tasks"
      : "/maintenance/purchase-orders";
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.poView)) redirect("/");
  const orgId = session.orgId;

  const po = await getPurchaseOrder(orgId, id);
  if (!po) notFound();

  // ใบงานต้นทาง — ดึงเฉพาะคนที่มีสิทธิ์ดูใบงาน คนที่ดูได้แค่ PR/PO ไม่ควรเห็น
  // หัวข้องานของใบงานที่ตัวเองเข้าไม่ถึงอยู่ดี
  const canSeeWo = hasPermission(session, MAINT_PERMS.workorderView);
  const [property, comments, users, sourceWo, allProperties] = await Promise.all([
    po.propertyId ? getProperty(orgId, po.propertyId) : Promise.resolve(null),
    listPoComments(orgId, id),
    listOrgUsers(orgId),
    po.workOrderId && canSeeWo
      ? getWorkOrder(orgId, po.workOrderId)
      : Promise.resolve(null),
    listProperties(orgId),
  ]);
  // ประวัติอนุมัติ/ไม่อนุมัติคำขอเลื่อน 3 ครั้งล่าสุด (เหมือนใบงาน) — จาก Log การใช้งาน ไม่ต้องมีตารางใหม่
  const dueHistory = ["approved", "ordered"].includes(po.status)
    ? (
        await prisma.maintenanceActivity.findMany({
          where: { orgId, entity: "purchase_order", entityId: id, detail: { path: ["dueKind"], equals: "decided" } },
          orderBy: { createdAt: "desc" },
          take: 3,
          select: { userId: true, detail: true },
        })
      ).map((a) => {
        const d = (a.detail ?? {}) as { status?: string; requestedBy?: string; from?: string | null; to?: string; note?: string | null };
        return { status: d.status === "approved" ? ("approved" as const) : ("rejected" as const), by: String(d.requestedBy ?? ""), from: d.from ?? null, to: String(d.to ?? ""), note: d.note ?? null, decidedBy: a.userId };
      })
    : [];
  const names = await userNameMap(orgId, [
    ...dueHistory.flatMap((h) => [h.by, h.decidedBy]),
    po.createdBy,
    po.poAssignedTo,
    po.receiverAssignedTo,
    po.orderedBy,
    po.receivedBy,
    po.inspectedBy,
    poDueRequestOf(po.dueRequest)?.by ?? null,
    ...comments.map((c) => c.userId),
  ]);

  const isCeo = hasPermission(session, MAINT_PERMS.poApprove);
  // ดำเนินการ/รับของ/คืนของ/ลบความเห็นของคนอื่น — CEO + ผู้ดูแลโมดูล (IT) · อนุมัติ/ปฏิเสธยังเป็นของ CEO
  // คนเดียว (isCeo) — เดิมใช้ isCeo ทั้งหมด ⇒ ADMIN ต้องมีสิทธิ์อนุมัติถึงจะจัดการได้ เลยได้แจ้งเตือน PR ทุกใบ
  const canManagePo = isCeo || hasPermission(session, MAINT_PERMS.admin);
  // คนที่ @ ได้ในคอมเมนต์ใบสั่งซื้อ (ทุกคนในบริษัท) — กล่องพิมพ์เลือกคน + ชื่อในข้อความขึ้นสีเด่น
  const mentionPeople = await orgMentionPeople(session.orgId);
  const isAdmin = isSuperAdmin(session);
  // ต้องรวมผู้รับของที่ถูกมอบหมายด้วย ไม่งั้นเขาจะไม่เห็นปุ่ม "รับของ"
  // (ฝั่ง action เช็คซ้ำด้วยเกณฑ์เดียวกัน — ดู assertCanProcess)
  const isAssignedUser =
    po.poAssignedTo === session.userId ||
    po.createdBy === session.userId ||
    po.receiverAssignedTo === session.userId;

  // แก้รายการอุปกรณ์ได้เฉพาะตอนรออนุมัติ — คนเปิด PR หรือคนจัดการ PR/PO (action เช็คซ้ำ)
  const canRemoveImages = canManagePo || isAssignedUser || hasPermission(session, MAINT_PERMS.poApprove);
  const canEditOrdered = ["ordered", "received"].includes(po.status) && (canManagePo || isAssignedUser);
  const canEditMeta = po.status !== "cancelled" && (canManagePo || isAssignedUser);
  const canEditItems = po.status === "pending" && (po.createdBy === session.userId || canManagePo);

  const poSet = await prisma.performanceSetting.findUnique({
    where: { orgId },
    select: { poDaysPending: true, poDaysApproved: true, poDaysOrdered: true },
  });
  const poDays = {
    pending: poSet?.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
    approved: poSet?.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
    ordered: poSet?.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
  };
  const meta = poStatusMeta(po.status, ceo);
  const items = poItemsFromJson(po.items);
  const total = Number(po.totalPrice);
  const receiptUrls =
    po.receiptImageUrls.length > 0
      ? po.receiptImageUrls
      : po.receiptImageUrl
        ? [po.receiptImageUrl]
        : [];

  return (
    <AppScaffold
      title="รายละเอียด PR/PO"
      width="max-w-none"
      backHref={backHref}
    >
      <MarkReadOnView referenceId={po.id} />

      {/* ─── หัวการ์ด ─── */}
      <Card className="mb-4 p-4 sm:p-5">
        {/* บอกประเภทใบ + เลขใบ — การ์ดบนบอร์ดงานไม่มีบรรทัดนี้แล้ว (ผู้ใช้ 13/12/2569) */}
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span data-testid="detail-kind" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#2563eb] px-2 py-0.5 font-semibold text-white">
            🛒 PR/PO สั่งซื้ออุปกรณ์
          </span>
          <span className="font-mono text-(--ink-soft)">{po.code}</span>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <h1 className="flex-1 text-xl font-bold text-(--ink)">{po.title}</h1>
          <span
            className="rounded-full px-2.5 py-1 text-xs"
            style={{
              color: meta.color,
              backgroundColor: `${meta.color}1a`,
              border: `1px solid ${meta.color}4d`,
            }}
          >
            {meta.label}
          </span>
          {po.isEmergencyPurchase && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px]"
              style={{ color: "#DC2626", backgroundColor: "#DC26261a", border: "1px solid #DC26264d" }}
            >
              <AlertTriangle className="h-3 w-3" /> ฉุกเฉิน
            </span>
          )}
          {po.isSelfPurchase && !po.isEmergencyPurchase && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px]"
              style={{ color: "#16A34A", backgroundColor: "#16A34A1a", border: "1px solid #16A34A4d" }}
            >
              <ShoppingBag className="h-3 w-3" /> ซื้อเอง
            </span>
          )}
        </div>

        {po.isEmergencyPurchase && po.emergencyReason && (
          <div
            className="mt-2 flex items-start gap-1.5 rounded-[8px] p-2.5 text-xs"
            style={{ backgroundColor: "#FEF2F2", border: "1px solid #FEE2E2", color: "#B91C1C" }}
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            เหตุผลฉุกเฉิน: {po.emergencyReason}
          </div>
        )}

        {property && (
          <p className="mt-2 inline-flex items-center gap-1 text-sm text-(--ink-soft)">
            <HomeIcon className="h-3.5 w-3.5" /> {property.name}
          </p>
        )}
        {sourceWo && (
          <p className="mt-1.5">
            <Link
              href={`/maintenance/work-orders/${sourceWo.id}`}
              className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
              style={{ color: "#0F766E" }}
            >
              <ClipboardList className="h-3.5 w-3.5 shrink-0" />
              จากใบงาน {sourceWo.code} · {sourceWo.title}
            </Link>
          </p>
        )}
        {po.poAssignedTo && (
          <p
            className="mt-1.5 inline-flex items-center gap-1 text-sm"
            style={{ color: "#1D4ED8" }}
          >
            <UserCog className="h-3.5 w-3.5" /> ผู้รับ PO:{" "}
            {names[po.poAssignedTo] ?? "-"}
          </p>
        )}
        {po.receiverAssignedTo && (
          <p
            className="mt-1.5 inline-flex items-center gap-1 text-sm"
            style={{ color: "#0F766E" }}
          >
            <PackageCheck className="h-3.5 w-3.5" /> ผู้รับของ:{" "}
            {names[po.receiverAssignedTo] ?? "-"}
          </p>
        )}
        {po.description && (
          <p className="mt-2 whitespace-pre-wrap text-sm text-(--ink)">
            {po.description}
          </p>
        )}

        <div className="my-3 border-t border-(--line)" />

        {/* ─── Timeline: เปิด PR → ดำเนินการซื้อ → รับของ ─── */}
        <TimelineRow
          icon={<FileEdit className="h-4 w-4" />}
          color="#C2410C"
          label="เปิด PR"
          who={(po.createdBy && names[po.createdBy]) || "ไม่ทราบ"}
          when={po.createdAt}
        />
        {po.orderedAt && (
          <TimelineRow
            icon={<Truck className="h-4 w-4" />}
            color="#4338CA"
            label="ดำเนินการซื้อ"
            who={(po.orderedBy && names[po.orderedBy]) || "ไม่ทราบ"}
            when={po.orderedAt}
          />
        )}
        {po.receivedAt && (
          <TimelineRow
            icon={<Package className="h-4 w-4" />}
            color="#15803D"
            label="รับของ"
            who={(po.receivedBy && names[po.receivedBy]) || "ไม่ทราบ"}
            when={po.receivedAt}
          />
        )}
      </Card>

      {/* ─── รายการอุปกรณ์ ─── */}
      {(() => {
        const box = (
          <Card className="mb-4 p-3">
            {total === 0 ? (
              <>
                <p className="text-xs text-(--ink-soft)">
                  รอกรอกราคาตอนรับของ
                </p>
                <ul className="mt-2 flex flex-col gap-1">
                  {items.map((it, i) => (
                    <li
                      key={i}
                      className="flex items-center gap-2 text-sm text-(--ink)"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-(--ink-soft)" />
                      {it.name}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-(--line) text-xs font-bold text-(--ink)">
                      <th className="py-1.5 text-left">ชื่อ</th>
                      <th className="py-1.5 text-center">จำนวน</th>
                      <th className="py-1.5 text-right">ราคา/หน่วย</th>
                      <th className="py-1.5 text-right">รวม</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, i) => (
                      <tr key={i} className="text-(--ink)">
                        <td className="py-1">{it.name}</td>
                        <td className="py-1 text-center">{it.qty}</td>
                        <td className="py-1 text-right">
                          ฿{it.unitPrice.toFixed(2)}
                        </td>
                        <td className="py-1 text-right">
                          ฿{(it.qty * it.unitPrice).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p
                  className="mt-2 border-t border-(--line) pt-2 text-right text-sm font-bold"
                  style={{ color: "#0D9488" }}
                >
                  รวม: ฿{total.toFixed(2)}
                </p>
              </div>
            )}
          </Card>
        );
        if (canEditOrdered) {
          return (
            <PoItemsEditButton id={id} items={items} withPricing action={updateOrderedItemsAction}>
              {box}
            </PoItemsEditButton>
          );
        }
        if (canEditItems) {
          return (
            <PoItemsEditButton id={id} items={items} withPricing={po.isEmergencyPurchase} action={updatePoItemsAction}>
              {items.length > 0 ? box : <p className="mb-4 text-sm text-(--ink-soft)">ยังไม่มีรายการ</p>}
            </PoItemsEditButton>
          );
        }
        return items.length > 0 ? (
          <>
            <h2 className="mb-2 text-base font-bold text-(--ink)">รายการอุปกรณ์</h2>
            {box}
          </>
        ) : null;
      })()}

      {/* ─── รูปประกอบ PR ─── */}
      {(po.prImageUrls.length > 0 || canRemoveImages) && (
        <SectionCard className="mb-4" title="รูปประกอบ PR">
          {canRemoveImages ? (
            <PoRemovablePhotos urls={po.prImageUrls} onRemove={removePoImageAction.bind(null, id, "pr")} onAdd={addPoImagesAction.bind(null, id, "pr")} />
          ) : (
            <PhotoStrip urls={po.prImageUrls} />
          )}
        </SectionCard>
      )}

      {canEditMeta && (
        <PoMetaEditor
          id={id}
          notes={po.notes}
          propertyId={po.propertyId}
          poAssignedTo={po.poAssignedTo}
          receiverAssignedTo={po.receiverAssignedTo}
          users={users.map((u) => ({ id: u.id, name: u.name }))}
          properties={allProperties.map((p) => ({ id: p.id, name: p.name }))}
          action={updatePoMetaAction}
        />
      )}

      {/* ─── หมายเหตุ ─── */}
      {po.notes && (
        <SectionCard className="mb-4" title="หมายเหตุ">
          <p className="whitespace-pre-wrap text-sm text-(--ink)">{po.notes}</p>
        </SectionCard>
      )}

      {/* ─── รูปใบเสร็จ ─── */}
      {(receiptUrls.length > 0 || (canRemoveImages && ["ordered", "received"].includes(po.status))) && (
        <SectionCard className="mb-4" title="รูปใบเสร็จ">
          {canRemoveImages ? (
            <PoRemovablePhotos urls={receiptUrls} onRemove={removePoImageAction.bind(null, id, "receipt")} onAdd={addPoImagesAction.bind(null, id, "receipt")} />
          ) : (
            <PhotoStrip urls={receiptUrls} />
          )}
        </SectionCard>
      )}

      {/* ─── กำหนดส่งของขั้นนี้ + ขอเลื่อน (7/12/2569) ─── */}
      {["approved", "ordered"].includes(po.status) && (() => {
        const dueDay = bangkokDayOf(poDueAt(po, poDays));
        const req = poDueRequestOf(po.dueRequest);
        const live = req && req.stage === po.status ? req : null;
        const liveFrom = live && typeof (po.dueRequest as { from?: unknown }).from === "string" ? String((po.dueRequest as { from: string }).from) : null;
        const me = session.userId;
        // กติกาเดียวกับใบงาน (ผู้ใช้ 13/12/2569)
        const access = poDueAccess(
          { userId: me, viewAll: canViewAll(session), approver: isCeo },
          { createdBy: po.createdBy, memberIds: [po.poAssignedTo, po.receiverAssignedTo, poResponsibleId(po)] }
        );
        return (
          <PoDuePanel
            id={id}
            stageLabel={po.status === "approved" ? "รอเริ่มซื้อ" : "กำลังซื้อ"}
            dueDay={dueDay}
            overdue={dueDay < bangkokDayOf(new Date())}
            extended={!!po.stageDueOn}
            request={live ? { date: live.date, from: liveFrom, reason: live.reason, by: live.by, byName: names[live.by] ?? "ไม่ทราบชื่อ" } : null}
            canEdit={access.canEdit}
            canRequest={access.canRequest}
            canDecide={live ? access.canDecide(live.by) : false}
            myId={me}
            history={dueHistory.map((h) => ({ ...h, byName: names[h.by] ?? "ไม่ทราบชื่อ", decidedByName: (h.decidedBy && names[h.decidedBy]) || "ไม่ทราบชื่อ" }))}
          />
        );
      })()}

      {/* ─── ตรวจรับของ (สวิตช์ตรวจรับของ 7/12/2569) ─── */}
      {po.inspectStatus && ["pending", "passed", "failed"].includes(po.inspectStatus) && (
        <PoInspectPanel
          id={id}
          status={po.inspectStatus as "pending" | "passed" | "failed"}
          canInspect={po.createdBy === session.userId || canManagePo}
          result={po.inspectedBy ? { byName: names[po.inspectedBy] ?? "ไม่ทราบชื่อ", at: fmtThaiDateTime(po.inspectedAt), note: po.inspectNote } : null}
        />
      )}

      {/* ─── ปุ่มดำเนินการตามสถานะ ─── */}
      <div className="mb-6 flex flex-col gap-2">
        {isCeo && po.status === "pending" && !po.isEmergencyPurchase && (
          <div className="flex gap-3">
            <ApproveNormalButton
              id={id}
              action={approveNormalAction}
              users={users.map((u) => ({
                id: u.id,
                label: u.name,
                sub: ROLE_LABEL_TH(u.roleCodes, ceo),
              }))}
            />
            <RejectButton id={id} action={rejectAction} />
          </div>
        )}

        {isCeo && po.status === "pending" && po.isEmergencyPurchase && (
          <div className="flex gap-3">
            <ApproveEmergencyButton
              id={id}
              total={total}
              reason={po.emergencyReason}
              action={approveEmergencyAction}
            />
            <RejectButton id={id} action={rejectAction} />
          </div>
        )}

        {po.status === "approved" &&
          !po.isSelfPurchase &&
          (canManagePo || isAssignedUser) && (
            <ConfirmOrderButton
              id={id}
              items={items}
              action={confirmOrderAction}
              defaultReceiverId={po.receiverAssignedTo ?? po.poAssignedTo}
              users={users.map((u) => ({
                id: u.id,
                label: u.name,
                sub: ROLE_LABEL_TH(u.roleCodes, ceo),
              }))}
            />
          )}

        {po.status === "ordered" &&
          !po.isSelfPurchase &&
          (canManagePo || isAssignedUser) && (
            <ReceiveButton
              id={id}
              action={receiveAction}
              receiverName={
                po.receiverAssignedTo
                  ? (names[po.receiverAssignedTo] ?? null)
                  : null
              }
            />
          )}

        {po.isSelfPurchase && po.status === "ordered" && (
          <SelfReceiveButton id={id} items={items} action={selfReceiveAction} />
        )}

        {po.status === "ordered" && canManagePo && <CancelOrderedButton id={id} action={cancelOrderedAction} />}

        {(po.status === "ordered" || po.status === "received") &&
          (canManagePo || isAssignedUser) && <ReturnLinkButton poId={id} />}
      </div>

      {/* ─── ความเห็น ─── */}
      <SectionCard title="ความเห็น" className="mb-4">
        <div className="mb-3 flex flex-col gap-3">
          {comments.length === 0 ? (
            <p className="text-[13px] text-(--ink-soft)">ยังไม่มีความเห็น</p>
          ) : (
            comments.map((c) => {
              const author = c.userId ? (names[c.userId] ?? "ไม่ทราบ") : "ไม่ทราบ";
              return (
                <PoCommentItem
                  key={c.id}
                  commentId={c.id}
                  kind={c.kind}
                  author={author}
                  timeLabel={fmtThaiDateTime(c.createdAt)}
                  content={c.content}
                  imageUrls={c.imageUrls}
                  editedAt={c.editedAt?.toISOString() ?? null}
                  // แก้ได้เฉพาะของตัวเอง (action เช็คซ้ำ) · ลบ: เจ้าของ หรือผู้อนุมัติลบของใครก็ได้
                  canEdit={c.userId === session.userId}
                  editAction={editPoCommentAction.bind(null, id)}
                  mentionPeople={mentionPeople}
                  deleteButton={
                    (c.userId === session.userId || canManagePo) && (
                      <CommentDeleteButton
                        commentId={c.id}
                        action={deletePoCommentAction.bind(null, id)}
                        hasImages={c.imageUrls.length > 0}
                      />
                    )
                  }
                />
              );
            })
          )}
        </div>
        <CommentComposer action={addPoCommentAction.bind(null, id)} mentionPeople={mentionPeople.filter((p) => p.id !== session.userId)} />
      </SectionCard>

      {isAdmin && (
        <DeleteButton
          id={id}
          action={deletePoAction}
          title={po.title}
          label="ลบ PR/PO"
          message={`ต้องการลบ "${po.title}" ใช่หรือไม่? ไม่สามารถกู้คืนได้`}
        />
      )}
    </AppScaffold>
  );
}
