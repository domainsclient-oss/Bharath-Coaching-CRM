"use client";

import { useState, useMemo } from "react";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument } from "@/services/firestoreService";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { IndianRupee, Banknote, Landmark, WalletCards, Users, Eye, Download } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { toast } from "@/hooks/use-toast";
import { exportToCSV } from "@/lib/exportToCSV";
import { StaffYearlyReport } from "@/components/hr/staff-yearly-report";

/** Month dropdown value for the whole year (shows the yearly report). */
const ALL_MONTHS = 0;

interface StaffDoc {
  id: string;
  staffId?: string;
  name: string;
  role: string;
  status: string;
  salary?: number;
  branchId: string;
}

interface PayrollDoc {
  id: string;
  staffId: string;
  monthYear: string;
  baseSalary: number;
  bonus: number;
  deductions: number;
  netSalary: number;
  status: "Paid" | "Unpaid";
  branchId: string;
  processedDate?: string;
}

interface AttendanceDoc {
  id: string;
  staffId: string;
  /** YYYY-MM-DD */
  date: string;
  status: string;
  notes?: string;
  branchId: string;
}

const STATUS_TONE: Record<string, string> = {
  Present: "text-green-600 border-green-200 bg-green-50",
  Absent: "text-red-600 border-red-200 bg-red-50",
  "Half Day": "text-amber-600 border-amber-200 bg-amber-50",
  "Half-Day": "text-amber-600 border-amber-200 bg-amber-50",
  Leave: "text-blue-600 border-blue-200 bg-blue-50",
};

const PayrollPage = () => {
  const { currentBranch } = useBranch();
  const today = new Date();

  const [selectedMonth, setSelectedMonth] = useState(today.getMonth() + 1);
  const [selectedYear,  setSelectedYear]  = useState(today.getFullYear());
  const [paymentStaff,  setPaymentStaff]  = useState<StaffDoc | null>(null);
  const [paymentDetails, setPaymentDetails] = useState({ bonus: "0", deductions: "0" });
  const [processing, setProcessing] = useState(false);

  const { data: allStaff, loading: staffLoading } = useFirestoreCollection<StaffDoc>(
    "staff", currentBranch,
  );
  const { data: payrollDocs, loading: payrollLoading } = useFirestoreCollection<PayrollDoc>(
    "payroll", currentBranch,
  );
  const { data: allAttendance, loading: attLoading } = useFirestoreCollection<AttendanceDoc>(
    "staffAttendance", currentBranch,
  );

  const activeStaff = useMemo(
    () => allStaff.filter(s => s.status === "Active"),
    [allStaff],
  );

  const monthYear = useMemo(
    () => `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`,
    [selectedYear, selectedMonth],
  );

  // ── Attendance for the month (formerly the Staff Monthly Report page) ─────
  // Filtered in memory to the selected month — no composite index needed.
  const monthAttendance = useMemo(
    () => allAttendance.filter(a => (a.date ?? "").startsWith(monthYear)),
    [allAttendance, monthYear],
  );
  // Working days = distinct days attendance was marked (22 if none yet), as the report counted them.
  const workingDays = useMemo(() => new Set(monthAttendance.map(a => a.date)).size || 22, [monthAttendance]);

  const attendanceOf = (staffId: string) => {
    const days = monthAttendance.filter(a => a.staffId === staffId).sort((a, b) => a.date.localeCompare(b.date));
    const present = days.filter(a => a.status === "Present").length;
    const absent  = days.filter(a => a.status === "Absent").length;
    const halfDay = days.filter(a => a.status === "Half Day" || a.status === "Half-Day").length;
    const leave   = days.filter(a => a.status === "Leave").length;
    const effectiveDays = present + halfDay * 0.5;
    const pct = workingDays > 0 ? Math.round((effectiveDays / workingDays) * 100) : 0;
    return { days, present, absent, halfDay, leave, effectiveDays, pct };
  };

  const staffPayrollData = useMemo(() => {
    return activeStaff.map(s => {
      const base = s.salary ?? 0;
      const entry = payrollDocs.find(p => p.staffId === s.id && p.monthYear === monthYear);
      return {
        attendance: attendanceOf(s.id),
        staff: s,
        payroll: entry ?? {
          id: "",
          staffId: s.id,
          monthYear,
          baseSalary: base,
          bonus: 0,
          deductions: 0,
          netSalary: base,
          status: "Unpaid" as const,
          branchId: currentBranch,
        },
      };
    });
  }, [activeStaff, payrollDocs, monthYear, currentBranch, monthAttendance, workingDays]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthLabel = new Date(selectedYear, selectedMonth - 1).toLocaleString("default", { month: "long", year: "numeric" });

  // One staff member's full month, opened from the View icon.
  const [viewId, setViewId] = useState<string | null>(null);
  const viewing = viewId ? staffPayrollData.find(p => p.staff.id === viewId) ?? null : null;

  const handleExport = () => {
    exportToCSV(
      ["Staff ID", "Name", "Role", "Working Days", "Present", "Absent", "Half Day", "Leave", "Att %",
        "Base Salary", "Bonus", "Deductions", "Net Salary", "Pay Status", "Paid On"],
      staffPayrollData.map(({ staff, payroll, attendance: a }) => [
        staff.staffId ?? staff.id, staff.name, staff.role, workingDays, a.present, a.absent, a.halfDay, a.leave, `${a.pct}%`,
        payroll.baseSalary, payroll.bonus, payroll.deductions, payroll.netSalary, payroll.status,
        payroll.processedDate ? new Date(payroll.processedDate).toLocaleDateString("en-IN") : "",
      ]),
      `payroll-${monthYear}`,
    );
  };

  const summary = useMemo(() => {
    const total   = staffPayrollData.reduce((s, p) => s + p.payroll.netSalary, 0);
    const paid    = staffPayrollData.filter(p => p.payroll.status === "Paid").reduce((s, p) => s + p.payroll.netSalary, 0);
    const paidCnt = staffPayrollData.filter(p => p.payroll.status === "Paid").length;
    return { total, paid, pending: total - paid, paidCnt };
  }, [staffPayrollData]);

  const handleProcessPayment = async () => {
    if (!paymentStaff) return;
    setProcessing(true);
    try {
      const bonus      = parseFloat(paymentDetails.bonus)      || 0;
      const deductions = parseFloat(paymentDetails.deductions) || 0;
      const baseSalary = paymentStaff.salary ?? 0;
      const netSalary  = baseSalary + bonus - deductions;

      const payload: Omit<PayrollDoc, "id"> = {
        staffId:       paymentStaff.id,
        monthYear,
        baseSalary,
        bonus,
        deductions,
        netSalary,
        status:        "Paid",
        processedDate: new Date().toISOString(),
        branchId:      currentBranch,
      };

      // Update if existing record exists, otherwise add new
      const existing = payrollDocs.find(p => p.staffId === paymentStaff.id && p.monthYear === monthYear);
      if (existing) {
        await updateDocument("payroll", existing.id, payload);
      } else {
        await addDocument("payroll", payload);
      }

      toast({ title: "Payment Processed", description: `₹${netSalary.toLocaleString("en-IN")} paid to ${paymentStaff.name}.` });
      setPaymentStaff(null);
      setPaymentDetails({ bonus: "0", deductions: "0" });
    } catch (err) {
      console.error("Payment failed:", err);
      toast({ title: "Error", description: "Could not process payment.", variant: "destructive" });
    } finally {
      setProcessing(false);
    }
  };

  const isLoading = staffLoading || payrollLoading || attLoading;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Staff Payroll" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        {/* Header */}
        <div className="flex justify-between items-center flex-wrap gap-3">
          <h1 className="text-2xl font-bold text-[#1E2A4A]">Staff Payroll</h1>
          <div className="flex items-center gap-3">
            <Select value={String(selectedMonth)} onValueChange={v => setSelectedMonth(Number(v))}>
              <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={String(ALL_MONTHS)}>All Months (Year)</SelectItem>
                {Array.from({ length: 12 }, (_, i) => (
                  <SelectItem key={i} value={String(i + 1)}>
                    {new Date(0, i).toLocaleString("default", { month: "long" })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={String(selectedYear)} onValueChange={v => setSelectedYear(Number(v))}>
              <SelectTrigger className="w-[110px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from({ length: 5 }, (_, i) => (
                  <SelectItem key={i} value={String(today.getFullYear() - i)}>
                    {today.getFullYear() - i}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedMonth !== ALL_MONTHS && (
            <Button variant="outline" className="gap-2" onClick={handleExport} disabled={isLoading || staffPayrollData.length === 0}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            )}
          </div>
        </div>

        {/* All Months: the whole year — payroll + attendance, with its own download */}
        {selectedMonth === ALL_MONTHS ? <StaffYearlyReport year={selectedYear} /> : (<>

        {/* Summary cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { icon: Users,      title: "Total Staff",     value: `${staffPayrollData.length}`,                                    bg: "bg-blue-100",   iconCls: "text-blue-800"  },
            { icon: Banknote,   title: "Total Salary",    value: `₹${summary.total.toLocaleString("en-IN")}`,                     bg: "bg-green-100",  iconCls: "text-green-800" },
            { icon: Landmark,   title: "Salary Paid",     value: `₹${summary.paid.toLocaleString("en-IN")}`,                     bg: "bg-yellow-100", iconCls: "text-yellow-800"},
            { icon: WalletCards,title: "Salary Pending",  value: `₹${summary.pending.toLocaleString("en-IN")}`,                  bg: "bg-red-100",    iconCls: "text-red-800"   },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.title}>
                <CardContent className="pt-6 flex items-center gap-4">
                  <div className={`p-3 rounded-full ${c.bg}`}><Icon size={24} className={c.iconCls} /></div>
                  <div>
                    <p className="text-sm text-muted-foreground">{c.title}</p>
                    <p className="text-xl font-bold">{c.value}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Table */}
        <Card>
          <CardHeader>
            <CardTitle>
              Payroll for {new Date(selectedYear, selectedMonth - 1).toLocaleString("default", { month: "long", year: "numeric" })}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Staff ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Base Salary</TableHead>
                  <TableHead>Net Salary</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(4)].map((_, i) => (
                    <TableRow key={i}>
                      {[...Array(7)].map((__, j) => (
                        <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : activeStaff.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                      No active staff found. Add staff under HR → Staff Directory.
                    </TableCell>
                  </TableRow>
                ) : staffPayrollData.map(({ staff, payroll }) => (
                  <TableRow key={staff.id}>
                    <TableCell className="font-mono text-xs">{staff.staffId ?? staff.id}</TableCell>
                    <TableCell className="font-medium">{staff.name}</TableCell>
                    <TableCell>{staff.role}</TableCell>
                    <TableCell>₹{payroll.baseSalary.toLocaleString("en-IN")}</TableCell>
                    <TableCell className="font-bold">₹{payroll.netSalary.toLocaleString("en-IN")}</TableCell>
                    <TableCell>
                      <Badge variant={payroll.status === "Paid" ? "default" : "destructive"}>
                        {payroll.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-[#0D7C8F]"
                          title={`View ${staff.name}'s monthly details`} onClick={() => setViewId(staff.id)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                        {payroll.status === "Unpaid" ? (
                          <Button size="sm" onClick={() => { setPaymentStaff(staff); setPaymentDetails({ bonus: "0", deductions: "0" }); }}>
                            Pay Now
                          </Button>
                        ) : (
                          <span className="text-sm text-muted-foreground">
                            Paid on {payroll.processedDate ? new Date(payroll.processedDate).toLocaleDateString("en-IN") : "—"}
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Staff monthly details (formerly the Staff Monthly Report) */}
        <Dialog open={!!viewing} onOpenChange={v => { if (!v) setViewId(null); }}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            {viewing && (() => {
              const { staff, payroll, attendance: a } = viewing;
              const rows: [string, React.ReactNode][] = [
                ["Base Salary", `₹${payroll.baseSalary.toLocaleString("en-IN")}`],
                ["Bonus / Incentives", payroll.bonus > 0 ? <span className="text-green-600">+₹{payroll.bonus.toLocaleString("en-IN")}</span> : "—"],
                ["Deductions", payroll.deductions > 0 ? <span className="text-red-600">−₹{payroll.deductions.toLocaleString("en-IN")}</span> : "—"],
              ];
              const notPresent = a.days.filter(d => d.status !== "Present");
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>{staff.name} — {monthLabel}</DialogTitle>
                    <DialogDescription>{staff.role}{staff.staffId ? ` · ${staff.staffId}` : ""}</DialogDescription>
                  </DialogHeader>

                  {/* Attendance summary */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase text-muted-foreground">Attendance Summary</p>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                      {[
                        ["Working Days", workingDays, "text-[#1E2A4A]"],
                        ["Present", a.present, "text-green-600"],
                        ["Absent", a.absent, "text-red-600"],
                        ["Half Day", a.halfDay, "text-amber-600"],
                        ["Leave", a.leave, "text-blue-600"],
                        ["Attendance", `${a.pct}%`, a.pct >= 90 ? "text-green-600" : a.pct >= 75 ? "text-amber-600" : "text-red-600"],
                      ].map(([label, value, tone]) => (
                        <div key={String(label)} className="rounded-lg bg-slate-50 p-2">
                          <p className={`text-lg font-bold ${tone}`}>{value}</p>
                          <p className="text-[11px] text-muted-foreground">{label}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Leave / absence details */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase text-muted-foreground">Leave &amp; Absence Details</p>
                    {notPresent.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {a.days.length ? "Present on every marked day." : "No attendance marked for this month yet."}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {notPresent.map(d => (
                          <Badge key={d.id} variant="outline" className={`text-xs ${STATUS_TONE[d.status] ?? ""}`}
                            title={d.notes || undefined}>
                            {new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {d.status}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Salary, deductions, payment */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase text-muted-foreground">Salary &amp; Payment</p>
                    <div className="rounded-lg border divide-y text-sm">
                      {rows.map(([label, value]) => (
                        <div key={label} className="flex justify-between px-3 py-2"><span className="text-muted-foreground">{label}</span><span>{value}</span></div>
                      ))}
                      <div className="flex justify-between px-3 py-2 font-bold"><span>Net Salary</span><span>₹{payroll.netSalary.toLocaleString("en-IN")}</span></div>
                      <div className="flex justify-between px-3 py-2">
                        <span className="text-muted-foreground">Payment</span>
                        <span>
                          <Badge variant={payroll.status === "Paid" ? "default" : "destructive"}>{payroll.status}</Badge>
                          {payroll.status === "Paid" && payroll.processedDate && (
                            <span className="ml-2 text-muted-foreground">on {new Date(payroll.processedDate).toLocaleDateString("en-IN")}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Day-by-day */}
                  {a.days.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold uppercase text-muted-foreground">Day-by-day Attendance</p>
                      <div className="rounded-lg border max-h-56 overflow-y-auto">
                        <Table>
                          <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead>Note</TableHead></TableRow></TableHeader>
                          <TableBody>
                            {a.days.map(d => (
                              <TableRow key={d.id}>
                                <TableCell className="text-sm">{new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</TableCell>
                                <TableCell><Badge variant="outline" className={`text-xs ${STATUS_TONE[d.status] ?? ""}`}>{d.status}</Badge></TableCell>
                                <TableCell className="text-xs text-muted-foreground">{d.notes || "—"}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  )}

                  <DialogFooter>
                    {payroll.status === "Unpaid" && (
                      <Button onClick={() => { setViewId(null); setPaymentStaff(staff); setPaymentDetails({ bonus: "0", deductions: "0" }); }}>
                        Pay Now
                      </Button>
                    )}
                    <DialogClose asChild><Button variant="outline">Close</Button></DialogClose>
                  </DialogFooter>
                </>
              );
            })()}
          </DialogContent>
        </Dialog>

        {/* Payment dialog */}
        <Dialog open={!!paymentStaff} onOpenChange={v => { if (!v) setPaymentStaff(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Process Payment for {paymentStaff?.name}</DialogTitle>
              <DialogDescription>
                Month: {new Date(selectedYear, selectedMonth - 1).toLocaleString("default", { month: "long", year: "numeric" })}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 items-center">
                <Label>Base Salary</Label>
                <p className="font-bold">₹{(paymentStaff?.salary ?? 0).toLocaleString("en-IN")}</p>
              </div>
              <div className="grid grid-cols-2 items-center gap-2">
                <Label htmlFor="bonus">Bonus / Incentives</Label>
                <Input id="bonus" type="number" min="0" value={paymentDetails.bonus}
                  onChange={e => setPaymentDetails(p => ({ ...p, bonus: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 items-center gap-2">
                <Label htmlFor="deductions">Deductions</Label>
                <Input id="deductions" type="number" min="0" value={paymentDetails.deductions}
                  onChange={e => setPaymentDetails(p => ({ ...p, deductions: e.target.value }))} />
              </div>
              <hr />
              <div className="grid grid-cols-2 items-center text-lg">
                <Label>Net Salary</Label>
                <p className="font-bold text-green-700">
                  ₹{(
                    (paymentStaff?.salary ?? 0)
                    + (parseFloat(paymentDetails.bonus) || 0)
                    - (parseFloat(paymentDetails.deductions) || 0)
                  ).toLocaleString("en-IN")}
                </p>
              </div>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline" disabled={processing}>Cancel</Button></DialogClose>
              <Button onClick={handleProcessPayment} disabled={processing}>
                <IndianRupee className="mr-2 h-4 w-4" />
                {processing ? "Processing..." : "Confirm Payment"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        </>)}
      </main>
    </div>
  );
};

export default PayrollPage;
