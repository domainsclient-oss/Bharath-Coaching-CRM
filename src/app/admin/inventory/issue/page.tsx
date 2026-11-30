"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import {
  ChevronRight, Plus, Search, ArrowLeftRight,
  CheckCircle2, Clock, AlertTriangle, RotateCcw, Hourglass, PackageCheck, CreditCard,
} from "lucide-react";
import { chargeItemToStudent, fillAwaitingStock, ISSUE_STATUS } from "@/lib/itemSales";
import { studentStatus } from "@/lib/studentStatus";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";

interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  availableStock: number;
  issuedStock: number;
  totalStock: number;
  reservedStock?: number;
  /** Price to students (0 = not sold) */
  price?: number;
  branchId: string;
}

interface IssueRecord {
  id: string;
  itemId: string;
  itemName: string;
  issuedTo: string;
  recipientType: "Student" | "Staff" | "Department";
  recipientId?: string;
  quantity: number;
  issueDate: string;
  expectedReturnDate?: string;
  returnDate?: string;
  status: "Issued" | "Returned" | "Lost" | "Awaiting Payment" | "Awaiting Stock" | "Cancelled";
  /** Fee record charging the student for it (lib/itemSales) */
  feeId?: string;
  amount?: number;
  issuedBy: string;
  branchId: string;
  remarks?: string;
}

const STATUS_COLORS: Record<string, string> = {
  Issued:             "bg-blue-100 text-blue-700",
  Returned:           "bg-green-100 text-green-700",
  Lost:               "bg-red-100 text-red-700",
  "Awaiting Payment": "bg-amber-100 text-amber-700",
  "Awaiting Stock":   "bg-orange-100 text-orange-700",
  Cancelled:          "bg-slate-100 text-slate-500",
};
const STATUS_FILTERS = ["Issued", "Awaiting Payment", "Awaiting Stock", "Returned", "Lost", "Cancelled"];

/** Local YYYY-MM-DD */
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const EMPTY_FORM = {
  itemId: "", issuedTo: "", recipientType: "Student" as IssueRecord["recipientType"],
  quantity: 1, issueDate: localToday(), studentId: "",
  expectedReturnDate: "", issuedBy: "Admin", remarks: "",
};

export default function IssueItemPage() {
  const { currentBranch } = useBranch();
  const [search,       setSearch]       = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [isOpen,       setIsOpen]       = useState(false);
  const [form,         setForm]         = useState(EMPTY_FORM);
  const [saving,       setSaving]       = useState(false);

  const { data: items,   loading: itemsLoading   } = useFirestoreCollection<InventoryItem>("inventoryItems", currentBranch);
  const { data: records, loading: recordsLoading } = useFirestoreCollection<IssueRecord>("issueRecords", currentBranch);

  const { data: allStudents } = useFirestoreCollection<{ id: string; name: string; class?: string; board?: string; subjects?: string[]; feeType?: string; status?: string; rollNo?: string }>("students", currentBranch);
  const students = useMemo(() => allStudents
    .filter(s => studentStatus(s.status) === "Active")
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "")), [allStudents]);
  // A priced item issued to a student: add its price to their fees (reserved until paid), or hand it over now.
  const [chargeFee,  setChargeFee]  = useState(true);
  const [handOverNow, setHandOverNow] = useState(false);

  const loading = itemsLoading || recordsLoading;

  const filtered = useMemo(() =>
    records.filter(r =>
      (statusFilter === "All" || r.status === statusFilter) &&
      (r.itemName.toLowerCase().includes(search.toLowerCase()) ||
       r.issuedTo.toLowerCase().includes(search.toLowerCase()))
    ),
    [records, statusFilter, search]
  );

  const selectedItem = useMemo(() =>
    items.find(i => i.id === form.itemId),
    [items, form.itemId]
  );

  const issuedCount   = records.filter(r => r.status === "Issued").length;
  const awaitingCount = records.filter(r => r.status === ISSUE_STATUS.awaitingPayment || r.status === ISSUE_STATUS.awaitingStock).length;
  const returnedCount = records.filter(r => r.status === "Returned").length;
  const lostCount     = records.filter(r => r.status === "Lost").length;

  const handleIssue = async () => {
    if (!form.itemId || !form.issuedTo) {
      toast({ title: "Missing fields", description: "Select an item and recipient.", variant: "destructive" });
      return;
    }
    const price = Number(selectedItem?.price) || 0;
    const student = form.recipientType === "Student" ? students.find(s => s.id === form.studentId) : undefined;
    if (form.recipientType === "Student" && price > 0 && chargeFee) {
      if (!student || !selectedItem) {
        toast({ title: "Choose the student", description: "Pick the student from the list so the fee goes to them.", variant: "destructive" });
        return;
      }
      setSaving(true);
      try {
        const { stock } = await chargeItemToStudent({
          item: selectedItem, qty: form.quantity, handOverNow, issueDate: form.issueDate, dueDate: form.issueDate,
          issuedBy: form.issuedBy, remarks: form.remarks,
          student: { studentId: student.id, studentName: student.name, class: student.class, board: student.board, subjects: student.subjects, feeType: student.feeType, branchId: currentBranch ?? "" },
        });
        toast({
          title: stock === "issued" ? "Item handed over" : "Item reserved",
          description: `₹${(price * form.quantity).toLocaleString("en-IN")} added to ${student.name}'s fees. `
            + (stock === "issued" ? "Collect it on Collect Fees." : "Give the item once the fee is fully paid on Collect Fees."),
        });
        setForm(EMPTY_FORM); setChargeFee(true); setHandOverNow(false);
        setIsOpen(false);
      } catch (err) {
        toast({ title: "Could not issue", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
      } finally {
        setSaving(false);
      }
      return;
    }
    if (selectedItem && form.quantity > (selectedItem.availableStock ?? 0)) {
      toast({ title: "Insufficient stock", description: `Only ${selectedItem.availableStock} ${selectedItem.unit} available.`, variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await addDocument("issueRecords", {
        itemId: form.itemId,
        itemName: selectedItem?.name ?? "",
        issuedTo: form.issuedTo,
        recipientType: form.recipientType,
        ...(student ? { recipientId: student.id } : {}),
        quantity: form.quantity,
        issueDate: form.issueDate,
        expectedReturnDate: form.expectedReturnDate || null,
        status: "Issued",
        issuedBy: form.issuedBy,
        branchId: currentBranch,
        remarks: form.remarks || null,
      });
      // Update inventory stock counts
      if (selectedItem) {
        await updateDocument("inventoryItems", selectedItem.id, {
          issuedStock:    (selectedItem.issuedStock    ?? 0) + form.quantity,
          availableStock: (selectedItem.availableStock ?? 0) - form.quantity,
        });
      }
      toast({ title: "Item Issued", description: `${selectedItem?.name} issued to ${form.issuedTo}.` });
      setForm(EMPTY_FORM);
      setIsOpen(false);
    } catch {
      toast({ title: "Error", description: "Failed to issue item.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleReturn = async (record: IssueRecord) => {
    try {
      const returnDate = new Date().toISOString().split("T")[0];
      await updateDocument("issueRecords", record.id, {
        status: "Returned",
        returnDate,
      });
      // Restore inventory stock counts
      const inventoryItem = items.find(i => i.id === record.itemId);
      if (inventoryItem) {
        await updateDocument("inventoryItems", inventoryItem.id, {
          issuedStock:    Math.max(0, (inventoryItem.issuedStock    ?? 0) - record.quantity),
          availableStock: (inventoryItem.availableStock ?? 0) + record.quantity,
        });
      }
      toast({ title: "Item Returned", description: "Stock updated successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to mark as returned.", variant: "destructive" });
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Issue Item" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/inventory" className="hover:text-[#0D7C8F]">Inventory</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Issue Item</span>
        </div>

        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Issue Item</h2>
          <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2">
                <Plus className="h-4 w-4" /> Issue Item
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ArrowLeftRight className="h-4 w-4 text-[#0D7C8F]" /> Issue Item
                </DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 py-2">
                <div className="space-y-1">
                  <Label>Item *</Label>
                  <Select value={form.itemId} onValueChange={v => setForm(f => ({ ...f, itemId: v }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select item..." />
                    </SelectTrigger>
                    <SelectContent>
                      {items.filter(i => (i.availableStock ?? 0) > 0).map(i => (
                        <SelectItem key={i.id} value={i.id}>
                          {i.name} ({i.availableStock} {i.unit} available)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedItem && (
                    <p className="text-xs text-muted-foreground">
                      Available: <span className="font-semibold text-green-600">{selectedItem.availableStock} {selectedItem.unit}</span>
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Recipient Type *</Label>
                    <Select value={form.recipientType} onValueChange={v => setForm(f => ({ ...f, recipientType: v as IssueRecord["recipientType"] }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Student">Student</SelectItem>
                        <SelectItem value="Staff">Staff</SelectItem>
                        <SelectItem value="Department">Department</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Quantity *</Label>
                    <Input type="number" min={1} max={selectedItem?.availableStock ?? 999}
                      value={form.quantity}
                      onChange={e => setForm(f => ({ ...f, quantity: Number(e.target.value) }))} />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label>Issued To *</Label>
                  {form.recipientType === "Student" ? (
                    <Select value={form.studentId} onValueChange={v => {
                      const st = students.find(s => s.id === v);
                      setForm(f => ({ ...f, studentId: v, issuedTo: st?.name ?? "" }));
                    }}>
                      <SelectTrigger><SelectValue placeholder="Select student..." /></SelectTrigger>
                      <SelectContent>
                        {students.map(st => (
                          <SelectItem key={st.id} value={st.id}>{st.name}{st.class ? ` — Class ${st.class}` : ""}{st.rollNo ? ` · ${st.rollNo}` : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input placeholder="Name of staff / department"
                      value={form.issuedTo}
                      onChange={e => setForm(f => ({ ...f, issuedTo: e.target.value }))} />
                  )}
                </div>

                {/* Priced item to a student: add to fees (reserved until paid) */}
                {form.recipientType === "Student" && (Number(selectedItem?.price) || 0) > 0 && (
                  <div className="rounded-lg border border-[#0D7C8F]/30 bg-teal-50/40 p-3 space-y-2 text-sm">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" className="mt-0.5 accent-[#0D7C8F]" checked={chargeFee} onChange={e => setChargeFee(e.target.checked)} />
                      <span>
                        Add <strong>₹{((Number(selectedItem?.price) || 0) * (form.quantity || 1)).toLocaleString("en-IN")}</strong> to the student&apos;s fees
                        <span className="block text-[11px] text-muted-foreground">
                          ₹{(Number(selectedItem?.price) || 0).toLocaleString("en-IN")} × {form.quantity || 1} · shown on Collect Fees as Study Material
                        </span>
                      </span>
                    </label>
                    {chargeFee && (
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input type="checkbox" className="mt-0.5 accent-[#0D7C8F]" checked={handOverNow} onChange={e => setHandOverNow(e.target.checked)} />
                        <span>
                          Hand over now (pay later)
                          <span className="block text-[11px] text-muted-foreground">
                            {handOverNow
                              ? "The item leaves stock now; the fee stays due."
                              : "Unticked: the item is reserved (set aside) and given once the fee is fully paid."}
                          </span>
                        </span>
                      </label>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Issue Date *</Label>
                    <Input type="date" value={form.issueDate}
                      onChange={e => setForm(f => ({ ...f, issueDate: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>Expected Return</Label>
                    <Input type="date" value={form.expectedReturnDate}
                      onChange={e => setForm(f => ({ ...f, expectedReturnDate: e.target.value }))} />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label>Remarks</Label>
                  <Input placeholder="Optional notes..."
                    value={form.remarks}
                    onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))} />
                </div>
              </div>
              <DialogFooter>
                <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A]" onClick={handleIssue} disabled={saving}>
                  {saving ? "Saving…"
                    : form.recipientType === "Student" && (Number(selectedItem?.price) || 0) > 0 && chargeFee && !handOverNow
                      ? "Reserve & Add Fee" : "Issue Item"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Currently Issued", value: issuedCount,   icon: Clock,          color: "bg-blue-100 text-blue-600"   },
            { label: "Awaiting Payment / Stock", value: awaitingCount, icon: Hourglass, color: "bg-amber-100 text-amber-600" },
            { label: "Returned",          value: returnedCount, icon: CheckCircle2,   color: "bg-green-100 text-green-600" },
            { label: "Lost / Missing",    value: lostCount,     icon: AlertTriangle,  color: "bg-red-100 text-red-600"     },
          ].map(({ label, value, icon: Icon, color }) => (
            <Card key={label} className="border-none shadow-sm">
              <CardContent className="p-4 flex items-center gap-3">
                <div className={`h-10 w-10 rounded-full flex items-center justify-center flex-shrink-0 ${color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{label}</p>
                  {loading
                    ? <Skeleton className="h-7 w-10 mt-1" />
                    : <p className="text-2xl font-bold text-[#1E2A4A]">{value}</p>
                  }
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Filters */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 flex flex-col md:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input autoCapitalize="off" className="pl-10" placeholder="Search item or recipient..."
                value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full md:w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All Status</SelectItem>
                {STATUS_FILTERS.map(st => <SelectItem key={st} value={st}>{st}</SelectItem>)}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        {/* Table */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-6">
            <CardTitle className="text-base">
              {loading ? "Loading…" : `Issue Records (${filtered.length})`}
            </CardTitle>
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Issued To</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-center">Qty</TableHead>
                <TableHead>Issue Date</TableHead>
                <TableHead>Expected Return</TableHead>
                <TableHead>Return Date</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                [...Array(4)].map((_, i) => (
                  <TableRow key={i}>
                    {[...Array(9)].map((__, j) => (
                      <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                    ))}
                  </TableRow>
                ))
              ) : filtered.length > 0 ? filtered.map(r => (
                <TableRow key={r.id} className="hover:bg-slate-50/50">
                  <TableCell className="font-semibold text-sm text-[#1E2A4A]">{r.itemName}</TableCell>
                  <TableCell>
                    <div>
                      <p className="text-sm font-medium">{r.issuedTo}</p>
                      {r.remarks && <p className="text-xs text-muted-foreground">{r.remarks}</p>}
                    </div>
                  </TableCell>
                  <TableCell><Badge variant="outline" className="text-xs">{r.recipientType}</Badge></TableCell>
                  <TableCell className="text-center font-bold">{r.quantity}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.issueDate}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.expectedReturnDate || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.returnDate || "—"}</TableCell>
                  <TableCell className="text-center">
                    <Badge className={`text-xs ${STATUS_COLORS[r.status] ?? ""}`}>
                      {r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {r.status === ISSUE_STATUS.awaitingPayment && r.recipientId && (
                      <Button size="sm" variant="outline" className="h-7 text-xs gap-1" asChild>
                        <Link href={`/admin/fees/collect?studentId=${r.recipientId}`}><CreditCard className="h-3 w-3" /> Collect fee</Link>
                      </Button>
                    )}
                    {r.status === ISSUE_STATUS.awaitingStock && (
                      <Button size="sm" variant="outline" className="h-7 text-xs gap-1 border-[#0D7C8F] text-[#0D7C8F]"
                        title="Stock has arrived: issue it (fee paid) or reserve it (fee not paid yet)"
                        onClick={async () => {
                          try {
                            const res = await fillAwaitingStock(r, localToday());
                            toast({ title: res === "issued" ? "Item issued" : "Item reserved", description: `${r.itemName} — ${r.issuedTo}` });
                          } catch (err) {
                            toast({ title: "Not yet", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
                          }
                        }}>
                        <PackageCheck className="h-3 w-3" /> Stock arrived
                      </Button>
                    )}
                    {r.status === "Issued" && (
                      <Button size="sm" variant="outline"
                        className="h-7 text-xs gap-1 text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700 hover:border-green-400"
                        onClick={() => handleReturn(r)}>
                        <RotateCcw className="h-3 w-3" /> Return
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )) : (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                    No issue records found{search || statusFilter !== "All" ? " matching your filters" : ""}.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      </main>
    </div>
  );
}
