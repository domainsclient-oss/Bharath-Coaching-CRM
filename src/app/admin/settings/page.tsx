"use client";

import { useState, useEffect } from "react";
import { useForm, Controller } from "react-hook-form";
import { useAuth } from "@/lib/auth-context";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Save, PlusCircle, Edit, Trash2, AlertTriangle, Building2, Users, Settings, Eye, EyeOff, IndianRupee, CalendarClock, Search } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { db } from "@/config/firebase";
import { doc, setDoc, collection, addDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { registerUser } from "@/services/authService";
import { ensureStaffRecord } from "@/lib/staffRecord";
import { SubjectPicker } from "@/components/academics/subject-picker";
import { findStaffByEmail } from "@/lib/teacherSetup";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { useSettings } from "@/context/SettingsContext";
import { useBranch } from "@/context/BranchContext";
import { toast } from "@/hooks/use-toast";
import { CLASSES, classLabel } from "@/config/academics";
import { useClassFees, CLASS_FEES_DOC, type ClassFees } from "@/hooks/useClassFees";
import { AcademicYearSettings } from "@/components/settings/academic-year-settings";
import { getAuditUser, logAudit } from "@/lib/auditLogger";

// ─── Types ────────────────────────────────────────────────────────────────────

interface CenterSettings {
  appName: string;
  contactEmail: string;
  contactPhone: string;
  currency: string;
  address: string;
}

interface BranchDoc {
  id: string;
  name: string;
  city: string;
  address?: string;
  phone?: string;
  headmaster?: string;
  status: string;
}

interface UserDoc {
  id: string;
  name: string;
  email: string;
  role: string;
  branchId?: string;
  status: string;
  rollNo?: string;
}

const ROLES = ["super_admin", "admin", "teacher", "student"];
const ROLE_COLOR: Record<string, string> = {
  super_admin: "bg-purple-100 text-purple-700",
  admin:       "bg-blue-100 text-blue-700",
  teacher:     "bg-teal-100 text-teal-700",
  student:     "bg-green-100 text-green-700",
};

// ─── General Settings ─────────────────────────────────────────────────────────

const GeneralSettings = () => {
  const { settings, loading } = useSettings();
  const [saving, setSaving]   = useState(false);

  const { register, handleSubmit, control, reset } = useForm<CenterSettings>({
    defaultValues: settings,
  });

  // When Firestore settings load, pre-fill the form
  useEffect(() => {
    if (!loading) reset(settings);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const onSubmit = async (data: CenterSettings) => {
    setSaving(true);
    try {
      await setDoc(doc(db, "settings", "general"), { ...data, updatedAt: serverTimestamp() }, { merge: true });
      toast({ title: "Settings Saved", description: "General settings updated successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to save settings.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="space-y-3">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-2"><Label>App Name</Label><Input {...register("appName")} placeholder="Academy Name" /></div>
        <div className="space-y-2"><Label>Contact Phone</Label><Input {...register("contactPhone")} placeholder="+91 99999 99999" /></div>
        <div className="space-y-2"><Label>Contact Email</Label><Input type="email" {...register("contactEmail")} placeholder="info@academy.com" /></div>
        <div className="space-y-2">
          <Label>Currency</Label>
          <Controller name="currency" control={control} render={({ field }) => (
            <Select onValueChange={field.onChange} value={field.value}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="INR">INR (₹)</SelectItem>
                <SelectItem value="USD">USD ($)</SelectItem>
                <SelectItem value="EUR">EUR (€)</SelectItem>
              </SelectContent>
            </Select>
          )} />
        </div>
      </div>
      <div className="space-y-2"><Label>Address</Label><Input {...register("address")} placeholder="Full address" /></div>
      <Button type="submit" className="bg-[#1E2A4A] hover:bg-[#0D7C8F]" disabled={saving}>
        <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save Changes"}
      </Button>
    </form>
  );
};

// ─── Class Fees ───────────────────────────────────────────────────────────────

const ClassFeeSettings = () => {
  const { classFees, loading } = useClassFees();
  const [form,   setForm]   = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // When Firestore fees load, pre-fill the form
  useEffect(() => {
    if (!loading) setForm(Object.fromEntries(CLASSES.map(c => [c, classFees[c] != null ? String(classFees[c]) : ""])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const handleSave = async () => {
    // Blank classes have no fixed fee yet; they're left out rather than saved as 0
    const fees: ClassFees = {};
    for (const [cls, value] of Object.entries(form)) {
      if (value.trim() !== "") fees[cls] = Number(value);
    }
    if (Object.values(fees).some(fee => !Number.isFinite(fee) || fee < 0)) {
      toast({ title: "Invalid Fee", description: "Fees must be zero or more.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, ...CLASS_FEES_DOC), { fees, updatedAt: serverTimestamp() });
      toast({ title: "Class Fees Saved", description: "Standard Batch fees updated successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to save class fees.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="space-y-3">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {CLASSES.map(cls => (
          <div key={cls} className="space-y-2">
            <Label htmlFor={`classFee-${cls}`}>{classLabel(cls)}</Label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-muted-foreground text-sm">₹</span>
              <Input
                id={`classFee-${cls}`}
                className="pl-7"
                type="number"
                min={0}
                placeholder="Not set"
                value={form[cls] ?? ""}
                onChange={e => setForm(prev => ({ ...prev, [cls]: e.target.value }))}
              />
            </div>
          </div>
        ))}
      </div>
      <Button type="button" onClick={handleSave} className="bg-[#1E2A4A] hover:bg-[#0D7C8F]" disabled={saving}>
        <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save Changes"}
      </Button>
    </div>
  );
};

// ─── Branch Management ────────────────────────────────────────────────────────

const BRANCH_EMPTY = { name: "", city: "", address: "", phone: "", headmaster: "", status: "active" };

const DEFAULT_BRANCHES = [
  { name: "Trichy", city: "Trichy", address: "Srirangam, Trichy", status: "active" },
];

const BranchManagement = () => {
  const { data: branches, loading } = useFirestoreCollection<BranchDoc>("branches", null, { filterByBranch: false });

  // Seed default branches into Firestore if collection is empty
  useEffect(() => {
    if (!loading && branches.length === 0) {
      const batch = writeBatch(db);
      DEFAULT_BRANCHES.forEach(b => {
        batch.set(doc(db, "branches", b.name), { ...b, createdAt: serverTimestamp() });
      });
      batch.commit().catch(() => {});
    }
  }, [loading, branches.length]);

  const [open,    setOpen]    = useState(false);
  const [editing, setEditing] = useState<BranchDoc | null>(null);
  const [form,    setForm]    = useState(BRANCH_EMPTY);
  const [saving,  setSaving]  = useState(false);
  const [delId,   setDelId]   = useState<string | null>(null);

  const openEdit = (b: BranchDoc) => { setEditing(b); setForm({ name: b.name, city: b.city, address: b.address ?? "", phone: b.phone ?? "", headmaster: b.headmaster ?? "", status: b.status }); setOpen(true); };

  const handleSave = async () => {
    if (!editing || !form.name.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, "branches", editing.id), { ...form, updatedAt: serverTimestamp() });
      toast({ title: "Branch Updated" });
      setOpen(false);
    } catch {
      toast({ title: "Error", description: "Failed to save branch.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!delId) return;
    try {
      await deleteDoc(doc(db, "branches", delId));
      toast({ title: "Branch Deleted" });
    } catch {
      toast({ title: "Error", description: "Failed to delete branch.", variant: "destructive" });
    } finally {
      setDelId(null);
    }
  };

  return (
    <>
      <Table>
        <TableHeader className="bg-slate-50">
          <TableRow>
            <TableHead>Branch Name</TableHead>
            <TableHead>City</TableHead>
            <TableHead>Phone</TableHead>
            <TableHead>Headmaster</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            [...Array(4)].map((_, i) => (
              <TableRow key={i}>{[...Array(6)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
            ))
          ) : branches.length === 0 ? (
            <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">Setting up your branch…</TableCell></TableRow>
          ) : branches.map(b => (
            <TableRow key={b.id} className="hover:bg-slate-50/50">
              <TableCell className="font-semibold text-sm text-[#1E2A4A]">{b.name}</TableCell>
              <TableCell className="text-sm">{b.city}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{b.phone || "—"}</TableCell>
              <TableCell className="text-sm">{b.headmaster || "—"}</TableCell>
              <TableCell>
                <Badge className={`text-[10px] ${b.status === "active" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>{b.status}</Badge>
              </TableCell>
              <TableCell className="space-x-1">
                <Button variant="ghost" size="icon" onClick={() => openEdit(b)}><Edit className="h-4 w-4" /></Button>
                {/* Deleting the last branch would orphan every student, fee and
                    attendance record tagged with its id, and branches can no
                    longer be added back from here. Offer it only once there is
                    a second branch to fall back to. */}
                {branches.length > 1 && (
                  <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDelId(b.id)}><Trash2 className="h-4 w-4" /></Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Edit dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Edit Branch</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            {[
              { label: "Branch Name *", key: "name",       placeholder: "e.g. Trichy Branch" },
              { label: "City *",        key: "city",       placeholder: "e.g. Trichy" },
              { label: "Address",       key: "address",    placeholder: "Full address" },
              { label: "Phone",         key: "phone",      placeholder: "+91 99999 99999" },
              { label: "Headmaster",    key: "headmaster", placeholder: "Name" },
            ].map(f => (
              <div key={f.key} className="space-y-1">
                <Label className="text-xs">{f.label}</Label>
                <Input placeholder={f.placeholder} value={(form as any)[f.key]} onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))} />
              </div>
            ))}
            <div className="space-y-1">
              <Label className="text-xs">Status</Label>
              <Select value={form.status} onValueChange={v => setForm(p => ({ ...p, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F]" onClick={handleSave} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={!!delId} onOpenChange={() => setDelId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Delete Branch?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This action cannot be undone.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDelId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

// ─── User Management ──────────────────────────────────────────────────────────

const USER_EMPTY = { name: "", email: "", rollNo: "", password: "", role: "admin", branchId: "", status: "active", subjects: [] as string[] };

/** Turns a Firebase error into something an office admin can act on. */
const saveErrorMessage = (err: any, isStudent: boolean): string => {
  switch (err?.code) {
    case "auth/email-already-in-use":
      return isStudent
        ? "A login already exists for this roll number."
        : "A login already exists for this email address.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/invalid-email":
      return isStudent
        ? "That roll number cannot be used. Use letters and numbers only."
        : "That email address is not valid.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is switched off. Enable it in Firebase Console under Authentication, Sign-in method.";
    case "auth/network-request-failed":
      return "Could not reach Firebase. Check the internet connection and try again.";
    case "permission-denied":
      return "Firestore rules rejected the write. Deploy the latest rules with: firebase deploy --only firestore:rules";
    default:
      return err?.message ?? "Failed to save user.";
  }
};

/** Login access changes appear as "Permission Change" in Reports → Audit Trail. */
const logPermission = (details: string) => {
  const who = getAuditUser();
  logAudit({ user: who?.name ?? "Unknown", role: who?.role ?? "", action: "Permission Change", module: "Users", details, branchId: who?.branchId ?? "" });
};

const UserManagement = () => {
  const { data: users, loading } = useFirestoreCollection<UserDoc>("users", null, { filterByBranch: false });
  const { branches, currentBranch } = useBranch();
  // Teacher logins: Subjects Taught lives on their Staff Directory record.
  const { data: staffList } = useFirestoreCollection<{ id: string; email?: string; subjects?: string[] }>("staff", currentBranch);

  // With a single branch there is nothing to choose, so the field is hidden and
  // new users are tagged with that branch automatically. Add a second branch
  // and the input comes back.
  const onlyBranchId = branches.length === 1 ? branches[0].id : null;

  const [open,    setOpen]    = useState(false);
  const [editing, setEditing] = useState<UserDoc | null>(null);
  const [form,    setForm]    = useState(USER_EMPTY);
  const [saving,  setSaving]  = useState(false);
  const [delId,   setDelId]   = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  // Search by name, email or roll number; filter by role.
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const shownUsers = users.filter(u => {
    const q = userSearch.trim().toLowerCase();
    return (roleFilter === "all" || u.role === roleFilter) &&
      (!q || [u.name, u.email, u.rollNo, u.role].some(f => (f ?? "").toLowerCase().includes(q)));
  });

  const openAdd  = () => {
    setEditing(null);
    setForm({ ...USER_EMPTY, branchId: onlyBranchId ?? "" });
    setShowPassword(false);
    setOpen(true);
  };
  const openEdit = (u: UserDoc) => {
    setEditing(u);
    setShowPassword(false);
    setForm({
      name: u.name, email: u.email, rollNo: u.rollNo ?? "", password: "", role: u.role, branchId: u.branchId ?? "", status: u.status,
      subjects: findStaffByEmail(staffList, u.email)?.subjects ?? [],
    });
    setOpen(true);
  };

  const isStudent = form.role === "student";
  // Students sign in at /student-login with a roll number; staff use an email.
  const loginId = isStudent ? form.rollNo : form.email;

  const handleSave = async () => {
    const name = form.name.trim();
    const login = loginId.trim();

    if (!name) {
      toast({ title: "Name is required", variant: "destructive" });
      return;
    }
    if (!login) {
      toast({
        title: isStudent ? "Roll number is required" : "Email is required",
        description: isStudent
          ? "Enter the roll number exactly as it appears on the student's record."
          : undefined,
        variant: "destructive",
      });
      return;
    }
    // A teacher needs subjects, or they see nothing to mark in Attendance.
    if (form.role === "teacher" && !form.subjects.length) {
      toast({
        title: "Pick the teacher's subjects",
        description: "Subjects Taught is needed so the teacher can mark subject-wise attendance.",
        variant: "destructive",
      });
      return;
    }
    if (!editing && form.password.trim().length < 6) {
      toast({
        title: "Password too short",
        description: "Firebase requires at least 6 characters.",
        variant: "destructive",
      });
      return;
    }

    // Teacher logins also belong in the Staff Directory (/admin/hr), which is a
    // separate collection. Falls back to the branch being viewed when the form
    // has none, so the record lands where the admin will look for it.
    const staffBranch = form.branchId.trim() || currentBranch || "";
    const syncStaff = () =>
      isStudent ? Promise.resolve(false) : ensureStaffRecord({ name, email: login, role: form.role, branchId: staffBranch, status: form.status, subjects: form.role === "teacher" ? form.subjects : undefined });

    setSaving(true);
    try {
      if (editing) {
        await updateDoc(doc(db, "users", editing.id), {
          name, role: form.role, branchId: form.branchId, status: form.status, updatedAt: serverTimestamp(),
        });
        // A role or active/inactive change alters what this login can do.
        const changes = [
          editing.role !== form.role ? `role ${editing.role} → ${form.role}` : "",
          editing.status !== form.status ? `status ${editing.status} → ${form.status}` : "",
        ].filter(Boolean);
        if (changes.length) logPermission(`Changed ${name}'s login: ${changes.join(", ")}`);
        const added = await syncStaff();
        toast({ title: "User Updated", description: added ? `${name} was also added to the Staff Directory.` : undefined });
      } else {
        await registerUser(login, form.password, { name, role: form.role, branchId: form.branchId.trim(), status: form.status } as any);
        logPermission(`Created a ${form.role} login for ${name} (${login})`);
        const added = await syncStaff();
        toast({
          title: "User Created",
          description: isStudent
            ? `${name} can sign in at /student-login with roll number ${login}.`
            : `${name} can now log in${added ? " and has been added to the Staff Directory" : ""}.`,
        });
      }
      setOpen(false);
    } catch (err: any) {
      console.error("Failed to save user:", err?.code, err);
      toast({ title: "Error", description: saveErrorMessage(err, isStudent), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!delId) return;
    try {
      const removed = users.find(u => u.id === delId);
      await deleteDoc(doc(db, "users", delId));
      logPermission(`Removed the login of ${removed?.name ?? "a user"}${removed?.role ? ` (${removed.role})` : ""}`);
      toast({ title: "User Removed", description: "Firestore record deleted. Firebase Auth account remains." });
    } catch {
      toast({ title: "Error", description: "Failed to delete user.", variant: "destructive" });
    } finally {
      setDelId(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input autoCapitalize="off" className="pl-9 h-9" placeholder="Search name, email or roll no…"
            value={userSearch} onChange={e => setUserSearch(e.target.value)} aria-label="Search users" />
        </div>
        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-40 h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Roles</SelectItem>
            {ROLES.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="sm" className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-1.5 ml-auto" onClick={openAdd}>
          <PlusCircle className="h-4 w-4" /> Add User
        </Button>
      </div>
      {(userSearch || roleFilter !== "all") && !loading && (
        <p className="text-xs text-muted-foreground mb-2">{shownUsers.length} of {users.length} users</p>
      )}

      <Table>
        <TableHeader className="bg-slate-50">
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email / Roll No</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            [...Array(4)].map((_, i) => (
              <TableRow key={i}>{[...Array(5)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
            ))
          ) : shownUsers.length === 0 ? (
            <TableRow><TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
              {users.length === 0 ? "No users found." : "No users match your search."}
            </TableCell></TableRow>
          ) : shownUsers.map(u => (
            <TableRow key={u.id} className="hover:bg-slate-50/50">
              <TableCell className="font-semibold text-sm text-[#1E2A4A]">{u.name}</TableCell>
              {/* Students have no real address — their login is the roll number. */}
              <TableCell className="text-xs text-muted-foreground">{u.rollNo ? u.rollNo.toUpperCase() : u.email}</TableCell>
              <TableCell><Badge className={`text-[10px] ${ROLE_COLOR[u.role] ?? "bg-slate-100 text-slate-700"}`}>{u.role}</Badge></TableCell>
              <TableCell>
                <Badge className={`text-[10px] ${u.status === "active" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>{u.status}</Badge>
              </TableCell>
              <TableCell className="space-x-1">
                <Button variant="ghost" size="icon" onClick={() => openEdit(u)}><Edit className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDelId(u.id)}><Trash2 className="h-4 w-4" /></Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Add/Edit dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Edit User" : "Add User"}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1"><Label className="text-xs">Name *</Label><Input placeholder="Full name" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} /></div>
            <div className="space-y-1">
              <Label className="text-xs">Role</Label>
              <Select value={form.role} onValueChange={v => setForm(p => ({ ...p, role: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{ROLES.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {isStudent ? (
              <div className="space-y-1">
                <Label className="text-xs">Student Roll No *</Label>
                <Input
                  placeholder="e.g. ROLL001"
                  value={form.rollNo}
                  disabled={!!editing}
                  onChange={e => setForm(p => ({ ...p, rollNo: e.target.value }))}
                />
                <p className="text-[11px] text-muted-foreground">
                  This is what the student types at the student login. It must match
                  the roll number on their student record.
                </p>
              </div>
            ) : (
              <div className="space-y-1"><Label className="text-xs">Email *</Label><Input type="email" placeholder="user@example.com" value={form.email} disabled={!!editing} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} /></div>
            )}
            {!editing && (
              <div className="space-y-1">
                <Label className="text-xs">Password *</Label>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="Min 6 characters"
                    value={form.password}
                    onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}
            {form.role === "teacher" && (
              <div className="space-y-1">
                <Label className="text-xs">Subjects Taught *</Label>
                <SubjectPicker value={form.subjects} onChange={v => setForm(p => ({ ...p, subjects: v }))} />
                <p className="text-[11px] text-muted-foreground">
                  Saved on the teacher&apos;s Staff Directory record. Also set them as Faculty in the Class Timetable so their periods show in Attendance.
                </p>
              </div>
            )}
            {!onlyBranchId && (
              <div className="space-y-1"><Label className="text-xs">Branch ID</Label><Input placeholder="e.g. Trichy (leave blank for all)" value={form.branchId} onChange={e => setForm(p => ({ ...p, branchId: e.target.value }))} /></div>
            )}
            <div className="space-y-1">
              <Label className="text-xs">Status</Label>
              <Select value={form.status} onValueChange={v => setForm(p => ({ ...p, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F]" onClick={handleSave} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={!!delId} onOpenChange={() => setDelId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Remove User?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This removes the Firestore record. The Firebase Auth account will remain.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDelId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const { user } = useAuth();
  // The academy runs from one branch, so branch settings stay out of sight.
  // Add a second branch and the tab comes back on its own (as the header switcher does).
  const { branches } = useBranch();
  const multiBranch = branches.length > 1;

  // A link can open a tab directly, e.g. /admin/settings?tab=academicYear.
  const [tab, setTab] = useState("general");
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted) setTab(wanted);
  }, []);

  if (user?.role !== "super_admin") {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="System Settings" />
        <main className="flex flex-col items-center justify-center flex-1 text-center p-8 gap-4">
          <AlertTriangle className="w-16 h-16 text-amber-400 opacity-60" />
          <h1 className="text-2xl font-bold text-[#1E2A4A]">Access Restricted</h1>
          <p className="text-muted-foreground">This page is only accessible to Super Administrators.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="System Settings" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className={`grid w-full ${multiBranch ? "grid-cols-5" : "grid-cols-4"}`}>
            <TabsTrigger value="general" className="gap-1.5"><Settings className="h-4 w-4" /> General</TabsTrigger>
            <TabsTrigger value="classFees" className="gap-1.5"><IndianRupee className="h-4 w-4" /> Class Fees</TabsTrigger>
            <TabsTrigger value="academicYear" className="gap-1.5"><CalendarClock className="h-4 w-4" /> Academic Year</TabsTrigger>
            {multiBranch && <TabsTrigger value="branches" className="gap-1.5"><Building2 className="h-4 w-4" /> Branches</TabsTrigger>}
            <TabsTrigger value="users" className="gap-1.5"><Users className="h-4 w-4" /> Users</TabsTrigger>
          </TabsList>

          <TabsContent value="general">
            <Card className="border-none shadow-sm">
              <CardHeader className="border-b py-3 px-6">
                <CardTitle className="text-sm font-bold text-[#1E2A4A]">General Settings</CardTitle>
                <CardDescription>Manage global application settings.</CardDescription>
              </CardHeader>
              <CardContent className="p-6"><GeneralSettings /></CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="classFees">
            <Card className="border-none shadow-sm">
              <CardHeader className="border-b py-3 px-6">
                <CardTitle className="text-sm font-bold text-[#1E2A4A]">Class Fees</CardTitle>
                <CardDescription>Fixed Standard Batch fee for each class. One-to-One fees are entered per student.</CardDescription>
              </CardHeader>
              <CardContent className="p-6"><ClassFeeSettings /></CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="academicYear">
            <Card className="border-none shadow-sm">
              <CardHeader className="border-b py-3 px-6">
                <CardTitle className="text-sm font-bold text-[#1E2A4A]">Academic Year</CardTitle>
                <CardDescription>When Class 12 finishes each year. Students move to Alumni automatically after it.</CardDescription>
              </CardHeader>
              <CardContent className="p-6"><AcademicYearSettings /></CardContent>
            </Card>
          </TabsContent>

          {multiBranch && (
          <TabsContent value="branches">
            <Card className="border-none shadow-sm">
              <CardHeader className="border-b py-3 px-6">
                <CardTitle className="text-sm font-bold text-[#1E2A4A]">Branch Management</CardTitle>
                <CardDescription>Your academy branch and its contact details.</CardDescription>
              </CardHeader>
              <CardContent className="p-6"><BranchManagement /></CardContent>
            </Card>
          </TabsContent>
          )}

          <TabsContent value="users">
            <Card className="border-none shadow-sm">
              <CardHeader className="border-b py-3 px-6">
                <CardTitle className="text-sm font-bold text-[#1E2A4A]">User Management</CardTitle>
                <CardDescription>Manage user accounts and roles.</CardDescription>
              </CardHeader>
              <CardContent className="p-6"><UserManagement /></CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
