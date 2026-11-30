"use client";

/**
 * Resource Library — the study materials staff share for this student's class
 * (or for all classes): notes, videos, documents, question papers and links.
 * Each opens in a new tab (Google Drive, YouTube or the web page).
 */

import { useMemo, useState } from 'react';
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MATERIAL_TYPES } from "@/lib/studyMaterials";
import { MaterialsTable, useMyStudyMaterials } from "@/components/student/study-materials";

const ResourceLibraryPage = () => {
  const { items, loading } = useMyStudyMaterials();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("all");
  const [selectedType, setSelectedType] = useState("all");

  const subjects = useMemo(
    () => ["all", ...Array.from(new Set(items.map(m => m.subject).filter(Boolean))).sort()],
    [items],
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter(m =>
      (!q || m.title.toLowerCase().includes(q) || (m.subject ?? "").toLowerCase().includes(q)) &&
      (selectedSubject === "all" || m.subject === selectedSubject) &&
      (selectedType === "all" || m.type === selectedType));
  }, [items, searchTerm, selectedSubject, selectedType]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Resource Library</h1>
        <p className="text-muted-foreground">Study materials shared by your teachers for your class.</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row gap-4">
            <Input autoCapitalize="off" placeholder="Search by title or subject..." value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)} className="md:max-w-sm" />
            <Select value={selectedSubject} onValueChange={setSelectedSubject}>
              <SelectTrigger className="w-full md:w-[200px]"><SelectValue placeholder="Filter by subject" /></SelectTrigger>
              <SelectContent>
                {subjects.map(s => <SelectItem key={s} value={s}>{s === 'all' ? 'All Subjects' : s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={selectedType} onValueChange={setSelectedType}>
              <SelectTrigger className="w-full md:w-[180px]"><SelectValue placeholder="Filter by type" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {MATERIAL_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <MaterialsTable items={filtered} loading={loading}
            empty={items.length === 0 ? "No materials have been shared for your class yet." : "No materials match your search."} />
        </CardContent>
      </Card>
    </div>
  );
};

export default ResourceLibraryPage;
