"use client";

/** Question papers staff share for this student's class (Study Materials of type "Question Paper"). */

import { useMemo, useState } from 'react';
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MaterialsTable, useMyStudyMaterials } from "@/components/student/study-materials";

const QuestionPapersPage = () => {
  const { items, loading } = useMyStudyMaterials();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("all");
  const [selectedYear, setSelectedYear] = useState("all");

  const papers = useMemo(() => items.filter(m => m.type === "Question Paper"), [items]);
  const subjects = useMemo(() => ["all", ...Array.from(new Set(papers.map(p => p.subject).filter(Boolean))).sort()], [papers]);
  const years = useMemo(
    () => ["all", ...Array.from(new Set(papers.map(p => (p.uploadedDate ?? "").slice(0, 4)).filter(Boolean))).sort().reverse()],
    [papers],
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return papers.filter(p =>
      (!q || p.title.toLowerCase().includes(q)) &&
      (selectedSubject === "all" || p.subject === selectedSubject) &&
      (selectedYear === "all" || (p.uploadedDate ?? "").startsWith(selectedYear)));
  }, [papers, searchTerm, selectedSubject, selectedYear]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Question Papers</h1>
        <p className="text-muted-foreground">Past and practice papers shared by your teachers.</p>
      </div>

      <Card>
        <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <Input autoCapitalize="off" placeholder="Search by title..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
          <Select value={selectedSubject} onValueChange={setSelectedSubject}>
            <SelectTrigger><SelectValue placeholder="Filter by subject" /></SelectTrigger>
            <SelectContent>{subjects.map(s => <SelectItem key={s} value={s}>{s === 'all' ? 'All Subjects' : s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={selectedYear} onValueChange={setSelectedYear}>
            <SelectTrigger><SelectValue placeholder="Filter by year" /></SelectTrigger>
            <SelectContent>{years.map(y => <SelectItem key={y} value={y}>{y === 'all' ? 'All Years' : y}</SelectItem>)}</SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <MaterialsTable items={filtered} loading={loading}
            empty={papers.length === 0 ? "No question papers have been shared for your class yet." : "No question papers match your search."} />
        </CardContent>
      </Card>
    </div>
  );
};

export default QuestionPapersPage;
