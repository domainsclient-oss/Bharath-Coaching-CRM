import { buildStudentReport, drawStudentReport, prepareReportFonts } from "@/lib/studentReport";
(async () => {
  const marks = [["Maths", 42, 50, "2026-11-05"], ["Maths", 18, 25, "2026-11-19"], ["Science", 38, 50, "2026-11-06"], ["Social", 21, 50, "2026-11-07"], ["English", 45, 50, "2026-11-08"]]
    .map(([subject, m, max, date]) => ({ studentId: "s1", subject: subject as string, marksObtained: m as number, maxMarks: max as number, date: date as string, testName: "Monthly Test" }));
  const prev = [["Maths", 30, 50, "2026-10-05"], ["Science", 45, 50, "2026-10-06"]].map(([subject, m, max, date]) => ({ studentId: "s1", subject: subject as string, marksObtained: m as number, maxMarks: max as number, date: date as string, testName: "Monthly Test" }));
  const att = Array.from({ length: 22 }, (_, i) => ({ studentId: "s1", date: `2026-11-${String(i + 1).padStart(2, "0")}`, status: i % 9 === 4 ? "Absent" : "Present" }));
  const r = buildStudentReport({ id: "s1", name: "Arun Kumar", rollNo: "BA-1042", class: "10", board: "CBSE", mode: "Offline" } as any, marks as any, att as any, 22, { month: "November", year: "2026", exam: "All Exams" }, prev as any);
  await prepareReportFonts();
  const c = drawStudentReport(r);
  const img = document.createElement("img"); img.src = c.toDataURL("image/png"); img.style.width = "1240px"; document.body.appendChild(img);
  (window as any).__result = { ok: true };
})().catch(e => { (window as any).__result = { error: String(e) }; });
