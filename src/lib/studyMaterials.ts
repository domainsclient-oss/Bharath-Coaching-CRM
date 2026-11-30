/**
 * Study materials (Firestore `studyMaterials`): links to notes, videos,
 * documents and question papers that staff share with a class. Each is either a
 * link (Google Drive / YouTube / any web page) or an uploaded PDF of up to
 * MAX_UPLOAD_MB, kept in the database (see "Uploaded PDFs" below).
 *
 * Shared by Teaching Plans → Study Materials (staff) and the student portal's
 * Resources and Question Papers pages, so both sides match a class the same way.
 */

import { classNumberOf } from "@/config/academics";
import { collection, deleteDoc, doc, getDocs, setDoc } from "firebase/firestore";
import { db } from "@/config/firebase";

export const STUDY_MATERIALS = "studyMaterials";

export const MATERIAL_TYPES = ["PDF", "Video", "Document", "Question Paper", "Link"] as const;
export type MaterialType = typeof MATERIAL_TYPES[number];

export interface StudyMaterial {
  id: string;
  title: string;
  subject: string;
  /** Class number ("10"); "" = every class. Older records may say "Class 10". */
  className: string;
  type: MaterialType;
  uploadedBy: string;
  uploadedDate: string;
  size?: string;
  /** Link (Drive / YouTube / web). Empty when the material is an uploaded PDF. */
  url: string;
  /** Uploaded PDF, stored as pieces under the material (see saveStoredFile). */
  fileName?: string;
  chunkCount?: number;
  branchId: string;
}

/** Hint shown under the link box, per type. */
export const LINK_HINT: Record<MaterialType, string> = {
  PDF:              "Upload the PDF to Google Drive → Share → \"Anyone with the link\" → Copy link, and paste it here.",
  Video:            "Paste a YouTube link, or a Google Drive video link shared as \"Anyone with the link\".",
  Document:         "Upload to Google Drive (Docs, Slides, Sheets, Word…) → Share → \"Anyone with the link\" → Copy link.",
  "Question Paper": "Upload the paper to Google Drive → Share → \"Anyone with the link\" → Copy link. It also appears under Question Papers for students.",
  Link:             "Any web page — e.g. a website, article or online practice test.",
};

/** A usable web link (http/https). */
export const isWebLink = (url?: string) => /^https?:\/\/\S+\.\S+/i.test((url ?? "").trim());

/** "" / "All" → every class; otherwise compare class numbers ("Class 10" = "10"). */
export function forClass(m: Pick<StudyMaterial, "className">, studentClass: string): boolean {
  const cls = classNumberOf(m.className);
  if (!cls) return true;
  return cls === classNumberOf(studentClass);
}

/** How a material's class reads. */
export const classText = (className?: string) => {
  const n = classNumberOf(className);
  return n ? `Class ${n}` : "All Classes";
};

// ─── Uploaded PDFs (no file storage needed) ──────────────────────────────────
// With no Firebase Storage on the project, an uploaded PDF is kept in the
// database itself: base64-encoded and split into pieces (each under
// Firestore's 1 MB document limit) at studyMaterials/{id}/chunks/{n}.
// Opening rebuilds the file in the browser.

export const MAX_UPLOAD_MB = 5;
const CHUNK_CHARS = 700_000;          // base64 characters per piece (~700 KB)
// The same storage serves other records too (e.g. an online exam's question paper): pass their collection.
const chunksOf = (materialId: string, col = STUDY_MATERIALS) => collection(db, col, materialId, "chunks");

/** Types that may be an uploaded PDF instead of a link. */
export const UPLOADABLE: readonly MaterialType[] = ["PDF", "Document", "Question Paper"];

export interface StoredFile {
  fileName: string;
  /** e.g. "application/pdf", "image/jpeg" */
  mimeType: string;
  /** e.g. "1.2 MB" */
  size: string;
  chunkCount: number;
}

/** Does this material carry an uploaded file (rather than a link)? */
export const hasStoredFile = (m: { chunkCount?: number }) => (m.chunkCount ?? 0) > 0;

/** Can a student open it — a stored file or a real link? */
export const isOpenable = (m: { chunkCount?: number; url?: string }) => hasStoredFile(m) || isWebLink(m.url);

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Why this file can't be uploaded, or null if it can. */
export function uploadProblem(file: File, allowImages = false): string | null {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const isImage = allowImages && /^image\/(jpeg|png|webp)$/.test(file.type);
  if (!isPdf && !isImage) return allowImages
    ? "Only a PDF or a photo (JPG / PNG / WEBP) can be uploaded."
    : "Only PDF files can be uploaded. For other files, use a Google Drive link.";
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return `This file is ${formatSize(file.size)} — the limit is ${MAX_UPLOAD_MB} MB.${allowImages ? "" : " Use a Google Drive link for bigger files."}`;
  return null;
}

const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
  r.onerror = () => reject(r.error ?? new Error("Could not read the file"));
  r.readAsDataURL(file);
});

/** Save a PDF under the material, replacing any earlier one. */
export async function saveStoredFile(materialId: string, file: File, previousChunks = 0, col = STUDY_MATERIALS): Promise<StoredFile> {
  const b64 = await toBase64(file);
  const pieces: string[] = [];
  for (let i = 0; i < b64.length; i += CHUNK_CHARS) pieces.push(b64.slice(i, i + CHUNK_CHARS));
  // One write per piece: each stays well under the request size limit.
  for (let i = 0; i < pieces.length; i++) {
    await setDoc(doc(chunksOf(materialId, col), String(i)), { i, data: pieces[i] });
  }
  // A shorter replacement leaves the old file's extra pieces behind — remove them.
  for (let i = pieces.length; i < previousChunks; i++) {
    await deleteDoc(doc(chunksOf(materialId, col), String(i))).catch(() => {});
  }
  return { fileName: file.name, mimeType: file.type || "application/pdf", size: formatSize(file.size), chunkCount: pieces.length };
}

/** Remove a material's stored PDF pieces. */
export async function deleteStoredFile(materialId: string, col = STUDY_MATERIALS) {
  const snap = await getDocs(chunksOf(materialId, col));
  await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
}

/** Rebuild the stored PDF as a Blob. */
export async function loadStoredFile(materialId: string, chunkCount: number, col = STUDY_MATERIALS, mimeType = "application/pdf"): Promise<Blob> {
  const snap = await getDocs(chunksOf(materialId, col));
  const parts = snap.docs.map(d => d.data() as { i: number; data: string }).sort((a, b) => a.i - b.i);
  if (parts.length < chunkCount) throw new Error("Part of this file is missing. Ask your teacher to upload it again.");
  const bin = atob(parts.map(p => p.data).join(""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/**
 * Open a material in a new tab: its link, or its stored PDF. The tab is opened
 * straight away (inside the click) so pop-up blockers allow it, then pointed at
 * the file once it has loaded.
 */
export async function openMaterial(
  m: { id: string; url?: string; chunkCount?: number; title?: string; mimeType?: string },
  col = STUDY_MATERIALS,
) {
  if (!hasStoredFile(m)) { window.open(m.url, "_blank", "noopener,noreferrer"); return; }
  const tab = window.open("", "_blank");
  if (tab) tab.document.title = m.title ? `Opening ${m.title}…` : "Opening…";
  try {
    const blob = await loadStoredFile(m.id, m.chunkCount ?? 0, col, m.mimeType || "application/pdf");
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url; else window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
