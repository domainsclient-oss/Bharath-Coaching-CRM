"use client";
// TEMPORARY — report rendering / PDF / ZIP check. Delete after verifying.
import { useEffect, useState } from "react";
import { buildStudentReport, drawStudentReport, prepareReportFonts, REPORT_W, REPORT_H } from "@/lib/studentReport";
import { canvasToJpeg, jpegToPdf, makeZip } from "@/lib/reportFiles";
const b64 = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export default function P() {
  const [img, setImg] = useState(""); const [pdf, setPdf] = useState(""); const [zip, setZip] = useState("");
  useEffect(() => { (async () => {
    const marks = [
      ["Maths", 42, 50, "2026-11-05", "Monthly Test"], ["Maths", 18, 25, "2026-11-19", "Unit Test"],
      ["Science", 38, 50, "2026-11-06", "Monthly Test"], ["Social", 21, 50, "2026-11-07", "Monthly Test"],
      ["English", 45, 50, "2026-11-08", "Monthly Test"], ["Tamil", 30, 50, "2026-11-09", "Monthly Test"],
    ].map(([subject, m, max, date, testName]) => ({ studentId: "s1", subject: subject as string, marksObtained: m as number, maxMarks: max as number, date: date as string, testName: testName as string }));
    const att = Array.from({ length: 22 }, (_, i) => ({ studentId: "s1", date: `2026-11-${String(i + 1).padStart(2, "0")}`, status: i % 9 === 4 ? "Absent" : "Present" }));
    const r = buildStudentReport({ id: "s1", name: "Arun Kumar", rollNo: "BA-1042", class: "10", board: "CBSE", mode: "Offline" }, marks, att, 22, { month: "November", year: "2026", exam: "All Exams" });
    await prepareReportFonts();
    const c = drawStudentReport(r); setImg(c.toDataURL("image/jpeg", 0.85));
    const jpeg = await canvasToJpeg(c); const p = await jpegToPdf(jpeg, REPORT_W, REPORT_H); setPdf(await b64(p));
    const z = await makeZip([{ name: "Arun-Kumar.pdf", blob: p }, { name: "Arun-Kumar.jpg", blob: jpeg }, { name: "Third-Student.pdf", blob: p }]); setZip(await b64(z));
  })(); }, []);
  return <div style={{ background: "#ddd" }}>{img && <img src={img} style={{ width: 1240 }} alt="r" />}<pre id="pdf" style={{ display: "none" }}>{pdf}</pre><pre id="zip" style={{ display: "none" }}>{zip}</pre></div>;
}
