'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/lib/auth-context';

export type BranchId = string;

export interface Branch {
  id: string;
  name: string;
  city?: string;
  location?: string;
  address?: string;
  phone?: string;
  headmaster?: string;
  status?: string;
}

// The academy operates from Trichy only. Extra branches can still be added in
// Settings › Branches — this list is just the fallback when Firestore has none.
const FALLBACK_BRANCHES: Branch[] = [
  { id: 'Trichy', name: 'Trichy', city: 'Trichy' },
];

function isTrichy(b: Branch) {
  return b.id.toLowerCase().includes('trichy') || b.name.toLowerCase().includes('trichy');
}

function sortBranches(list: Branch[]): Branch[] {
  const trichy = list.filter(isTrichy);
  const others = list.filter(b => !isTrichy(b)).sort((a, b) => a.name.localeCompare(b.name));
  return [...trichy, ...others];
}

interface BranchContextType {
  currentBranch: BranchId;
  setBranchId: (id: BranchId) => void;
  branches: Branch[];
  isAllBranches: boolean;
  setIsAllBranches: (val: boolean) => void;
  /** False until the signed-in user's branch list has loaded (currentBranch may still be the fallback). */
  branchReady: boolean;
}

const BranchContext = createContext<BranchContextType | undefined>(undefined);

export function BranchProvider({ children }: { children: React.ReactNode }) {
  const [currentBranch, setBranchId]     = useState<BranchId>('Trichy');
  const [branches,      setBranches]     = useState<Branch[]>(FALLBACK_BRANCHES);
  const [isAllBranches, setIsAllBranches]= useState(false);
  // Branches can only be read once someone is signed in (Firestore rules). The
  // provider is already mounted on the login page, so the list is (re)loaded
  // whenever the signed-in user changes — otherwise a fresh login kept the
  // fallback branch until the page was refreshed, and every branch-filtered
  // page (Daily Work Done, Attendance, …) came back empty.
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const pickedFor = useRef<string | null>(null);   // user the branch was chosen for
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const branchReady = !uid || readyFor === uid;

  useEffect(() => {
    if (!uid) { pickedFor.current = null; return; }
    const applyFallback = () => {
      setBranches(FALLBACK_BRANCHES);
      if (pickedFor.current !== uid) { setBranchId('Trichy'); pickedFor.current = uid; }
      setReadyFor(uid);
    };
    const unsub = onSnapshot(
      collection(db, 'branches'),
      (snap) => {
        if (snap.empty) { applyFallback(); return; }
        const loaded: Branch[] = snap.docs.map(d => ({ id: d.id, ...d.data() } as Branch));
        const active = loaded.filter(b => !b.status || b.status === 'active');
        const sorted = sortBranches(active.length > 0 ? active : loaded);
        setBranches(sorted);
        if (pickedFor.current !== uid) {
          // First load for this login: default to Trichy (first in sorted list).
          setBranchId(sorted[0].id);
          pickedFor.current = uid;
        } else {
          // Later updates: only switch if the current branch was removed.
          setBranchId(prev => (sorted.find(b => b.id === prev) ? prev : sorted[0].id));
        }
        setReadyFor(uid);
      },
      (err) => {
        console.error('[BranchProvider] could not load branches:', err);
        applyFallback();
      },
    );
    return () => unsub();
  }, [uid]);

  return (
    <BranchContext.Provider value={{ currentBranch, setBranchId, branches, isAllBranches, setIsAllBranches, branchReady }}>
      {children}
    </BranchContext.Provider>
  );
}

export function useBranch() {
  const context = useContext(BranchContext);
  if (context === undefined) throw new Error('useBranch must be used within a BranchProvider');
  return context;
}

export function useBranchData() {
  const { currentBranch } = useBranch();
  return { branchId: currentBranch, currentBranch };
}

export const mockBranches = FALLBACK_BRANCHES;
