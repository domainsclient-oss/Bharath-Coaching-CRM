/**
 * Inventory items sold to students (handbook, bag, uniform …).
 *
 *   Item has a price ─► Issue to a student with "Add to fees"
 *        │                 · a fee record "Study Material – <item>" (price × qty)
 *        │                 · an issue record ⏳ Awaiting Payment
 *        │                 · stock RESERVED: available −qty, reserved +qty
 *        │                   (nobody else can be given those pieces)
 *        ├─ fee fully paid (Collect Fees, same transaction as the payment)
 *        │                 · reserved −qty, issued +qty · issue record ✅ Issued
 *        └─ fee removed before it was paid
 *                          · reserved −qty, available +qty · issue record ✖ Cancelled
 *
 * "Hand over now (pay later)": the item leaves stock at once (issued +qty) and the
 * fee is still added. With no stock when charged (e.g. a handbook at admission),
 * nothing is reserved: the item is issued on payment if stock has arrived, else the
 * issue record waits as ⏳ Awaiting Stock.
 *
 * Fee record fields: inventoryItemId, itemQty, issueRecordId, stockReserved,
 * stockIssued (set once — never issued twice), bookPending.
 */

import {
  collection, doc, increment, runTransaction, serverTimestamp,
  type DocumentReference, type Transaction,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { newBillNo, type Installment } from "@/lib/studentFees";

export const ISSUE_STATUS = {
  issued: "Issued",
  awaitingPayment: "Awaiting Payment",
  awaitingStock: "Awaiting Stock",
  cancelled: "Cancelled",
  returned: "Returned",
} as const;

export interface SellableItem {
  id: string;
  name: string;
  unit?: string;
  price?: number;
  availableStock?: number;
  reservedStock?: number;
  issuedStock?: number;
}

/** The link between a fee record and the item it charges for. */
export interface ItemFeeFields {
  inventoryItemId?: string;
  itemQty?: number;
  issueRecordId?: string;
  handbook?: boolean;
  stockReserved?: boolean;
  stockIssued?: boolean;
  bookPending?: boolean;
}

export interface ChargeStudent {
  studentId: string;
  studentName: string;
  class?: string;
  board?: string;
  subjects?: string[];
  feeType?: string;
  branchId: string;
}

/**
 * Charge an item to a student: fee record + issue record + stock, all in one
 * transaction. Returns the fee record id and what happened to the stock.
 */
export async function chargeItemToStudent(opts: {
  item: SellableItem;
  student: ChargeStudent;
  qty?: number;
  /** Give it now; the student pays later */
  handOverNow?: boolean;
  dueDate?: string;
  issueDate: string;
  issuedBy?: string;
  remarks?: string;
  /** Marks the admission handbook */
  handbook?: boolean;
}): Promise<{ feeId: string; stock: "reserved" | "issued" | "none" }> {
  const { item, student } = opts;
  const qty = Math.max(1, Math.floor(opts.qty ?? 1));
  const price = Number(item.price) || 0;
  if (price <= 0) throw new Error(`${item.name} has no price — set one in Inventory → Add Item.`);
  const total = price * qty;
  const label = qty > 1 ? `${item.name} × ${qty}` : item.name;
  const itemRef = doc(db, "inventoryItems", item.id);
  const feeRef = doc(collection(db, "fees"));
  const issueRef = doc(collection(db, "issueRecords"));

  let stock: "reserved" | "issued" | "none" = "none";
  await runTransaction(db, async tx => {
    const snap = await tx.get(itemRef);
    if (!snap.exists()) throw new Error("This item no longer exists.");
    const available = Number(snap.data().availableStock) || 0;
    if (opts.handOverNow && available < qty) throw new Error(`Only ${available} in stock — can't hand over ${qty} now.`);

    stock = opts.handOverNow ? "issued" : available >= qty ? "reserved" : "none";
    if (stock === "issued") tx.update(itemRef, { availableStock: increment(-qty), issuedStock: increment(qty) });
    if (stock === "reserved") tx.update(itemRef, { availableStock: increment(-qty), reservedStock: increment(qty) });

    const installments: Installment[] = [{ amount: total, date: opts.dueDate ?? "" }];
    tx.set(feeRef, {
      studentId: student.studentId, studentName: student.studentName,
      class: student.class ?? "", board: student.board ?? "", subjects: student.subjects ?? [],
      feeType: student.feeType ?? "Standard",
      feeFor: "Study Material", description: label,
      totalFee: total, installments, amountPaid: 0, balance: total, status: "Unpaid",
      dueDate: opts.dueDate ?? "", paymentDate: null, mode: null,
      billNo: newBillNo(), source: opts.handbook ? "handbook" : "inventory",
      ...(opts.handbook ? { handbook: true } : {}),
      inventoryItemId: item.id, itemQty: qty, issueRecordId: issueRef.id,
      stockReserved: stock === "reserved", stockIssued: stock === "issued",
      branchId: student.branchId, createdAt: serverTimestamp(),
    });
    tx.set(issueRef, {
      itemId: item.id, itemName: item.name, issuedTo: student.studentName,
      recipientType: "Student", recipientId: student.studentId, quantity: qty,
      issueDate: opts.issueDate,
      status: stock === "issued" ? ISSUE_STATUS.issued : stock === "reserved" ? ISSUE_STATUS.awaitingPayment : ISSUE_STATUS.awaitingStock,
      issuedBy: opts.issuedBy ?? "Admin", feeId: feeRef.id, amount: total,
      remarks: opts.remarks || (opts.handOverNow ? "Handed over — fee to be paid" : "Given when the fee is fully paid"),
      branchId: student.branchId,
    });
  });
  return { feeId: feeRef.id, stock };
}

/** A fee record as read inside the payment transaction. */
export interface PayingFee extends ItemFeeFields {
  id: string;
  ref: DocumentReference;
  billNo?: string;
}

/**
 * Collect Fees, inside its transaction: for fee records this payment pays in
 * full, move their item out of stock. Call `read` before any write, then
 * `write` — Firestore transactions need every read first.
 * Returns the extra fields to save on each fee record, and names for the message.
 */
export function itemIssuesOnPayment(finishing: PayingFee[], ctx: {
  studentId: string; studentName: string; payDate: string; branchId: string;
}) {
  const due = finishing.filter(f => f.inventoryItemId && !f.stockIssued);
  const itemIds = [...new Set(due.map(f => f.inventoryItemId!))];
  const itemRefs = itemIds.map(id => doc(db, "inventoryItems", id));

  return {
    async read(tx: Transaction) {
      const snaps = await Promise.all(itemRefs.map(r => tx.get(r)));
      return new Map(snaps.map((s, i) => [itemIds[i], s.exists()
        ? { available: Number(s.data().availableStock) || 0, name: String(s.data().name ?? "Item") }
        : null]));
    },
    write(tx: Transaction, items: Map<string, { available: number; name: string } | null>) {
      const feeFields = new Map<string, Record<string, unknown>>();
      const issued: string[] = [], pending: string[] = [];
      for (const f of due) {
        const qty = Math.max(1, f.itemQty ?? 1);
        const it = items.get(f.inventoryItemId!);
        const name = it?.name ?? "Item";
        const itemRef = doc(db, "inventoryItems", f.inventoryItemId!);
        const issueRef = f.issueRecordId ? doc(db, "issueRecords", f.issueRecordId) : doc(collection(db, "issueRecords"));
        const issueDone = {
          status: ISSUE_STATUS.issued, issueDate: ctx.payDate,
          remarks: `Fee paid${f.billNo ? ` — Bill ${f.billNo}` : ""}`,
        };
        if (f.stockReserved) {
          // Reserved at issue: it was set aside, now it is handed over.
          tx.update(itemRef, { reservedStock: increment(-qty), issuedStock: increment(qty) });
        } else if (it && it.available >= qty) {
          it.available -= qty;
          tx.update(itemRef, { availableStock: increment(-qty), issuedStock: increment(qty) });
        } else {
          // Paid, but nothing in stock: issue it when stock arrives.
          feeFields.set(f.id, { bookPending: true });
          if (f.issueRecordId) tx.update(issueRef, { status: ISSUE_STATUS.awaitingStock, remarks: "Paid — waiting for stock" });
          pending.push(name);
          continue;
        }
        if (f.issueRecordId) tx.update(issueRef, issueDone);
        else tx.set(issueRef, {
          itemId: f.inventoryItemId, itemName: name, issuedTo: ctx.studentName, recipientType: "Student",
          recipientId: ctx.studentId, quantity: qty, issuedBy: "Fee payment", feeId: f.id, branchId: ctx.branchId, ...issueDone,
        });
        feeFields.set(f.id, { stockIssued: true, stockReserved: false, bookPending: false, issueRecordId: issueRef.id });
        issued.push(name);
      }
      return { feeFields, issued, pending };
    },
  };
}

/**
 * A fee record for an item is being removed: put the stock back.
 * Reserved → released (available again) and the issue Cancelled;
 * already issued → back in stock and the issue Returned.
 */
export async function releaseItemForFee(f: ItemFeeFields & { id: string }, today: string) {
  if (!f.inventoryItemId) return;
  const qty = Math.max(1, f.itemQty ?? 1);
  const itemRef = doc(db, "inventoryItems", f.inventoryItemId);
  const issueRef = f.issueRecordId ? doc(db, "issueRecords", f.issueRecordId) : null;
  await runTransaction(db, async tx => {
    const snap = await tx.get(itemRef);
    const issueSnap = issueRef ? await tx.get(issueRef) : null;
    if (snap.exists()) {
      if (f.stockIssued) tx.update(itemRef, { issuedStock: increment(-qty), availableStock: increment(qty) });
      else if (f.stockReserved) tx.update(itemRef, { reservedStock: increment(-qty), availableStock: increment(qty) });
    }
    if (f.issueRecordId && issueSnap?.exists()) {
      tx.update(doc(db, "issueRecords", f.issueRecordId), f.stockIssued
        ? { status: ISSUE_STATUS.returned, returnDate: today }
        : { status: ISSUE_STATUS.cancelled, remarks: "Fee removed before payment" });
    }
  });
}

/**
 * An issue record waiting for stock (charged or paid when none was left), now
 * that stock has arrived: paid in full → issued; not paid yet → reserved.
 */
export async function fillAwaitingStock(r: { id: string; itemId: string; quantity: number; feeId?: string }, today: string): Promise<"issued" | "reserved"> {
  const qty = Math.max(1, r.quantity || 1);
  const itemRef = doc(db, "inventoryItems", r.itemId);
  const feeRef = r.feeId ? doc(db, "fees", r.feeId) : null;
  let result = "reserved" as "issued" | "reserved";
  await runTransaction(db, async tx => {
    const item = await tx.get(itemRef);
    const fee = feeRef ? await tx.get(feeRef) : null;
    if (!item.exists()) throw new Error("This item no longer exists.");
    const available = Number(item.data().availableStock) || 0;
    if (available < qty) throw new Error(`Still only ${available} in stock.`);
    const f = fee?.exists() ? fee.data() : null;
    const paid = !f || (Number(f.amountPaid) || 0) >= (Number(f.totalFee) || 0);
    result = paid ? "issued" : "reserved";
    if (paid) {
      tx.update(itemRef, { availableStock: increment(-qty), issuedStock: increment(qty) });
      tx.update(doc(db, "issueRecords", r.id), { status: ISSUE_STATUS.issued, issueDate: today, remarks: "Fee paid — issued when stock arrived" });
      if (feeRef && f) tx.update(feeRef, { stockIssued: true, stockReserved: false, bookPending: false });
    } else {
      tx.update(itemRef, { availableStock: increment(-qty), reservedStock: increment(qty) });
      tx.update(doc(db, "issueRecords", r.id), { status: ISSUE_STATUS.awaitingPayment, remarks: "Reserved — given when the fee is fully paid" });
      if (feeRef && f) tx.update(feeRef, { stockReserved: true });
    }
  });
  return result;
}
