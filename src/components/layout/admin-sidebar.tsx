'use client';

import { useState } from 'react';
import { LogOut, School } from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from '@/components/ui/sidebar';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { useAuth } from '@/lib/auth-context';
import Image from 'next/image';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SidebarNav } from '@/components/layout/sidebar-nav/sidebar-nav';


// ─── Helpers ──────────────────────────────────────────────────────────────────

function getInitials(name: string) {
  if (!name) return 'A';
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AdminSidebar() {
  const { user, logout } = useAuth();
  const userRole = user?.role ?? 'admin';
  const [showLogout, setShowLogout] = useState(false);

  return (
    <Sidebar collapsible="icon">
      {/* Header */}
      <SidebarHeader className="border-b px-3 py-2">
        <div className="flex items-center">
          {/* Expanded: full logo */}
          <div className="group-data-[collapsible=icon]:hidden">
            <Image
              src="/Logo-bcc.webp"
              alt="Bharath Academy"
              width={160}
              height={48}
              className="object-contain"
              priority
            />
          </div>
          {/* Collapsed: icon-only fallback */}
          <div className="hidden group-data-[collapsible=icon]:flex h-8 w-8 items-center justify-center rounded-lg bg-[#1E2A4A]">
            <School className="h-4 w-4 text-white" />
          </div>
        </div>
      </SidebarHeader>

      {/* Main nav — groups, search, active highlighting: see sidebar-nav/ */}
      <SidebarContent className="gap-0">
        <SidebarNav userRole={userRole} />
      </SidebarContent>

      {/* Footer */}
      <SidebarFooter className="border-t p-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="w-full cursor-pointer"
              onClick={() => setShowLogout(true)}
              tooltip="Log out"
            >
              <Avatar className="h-8 w-8 flex-shrink-0">
                <AvatarFallback className="bg-primary text-primary-foreground text-xs font-bold">
                  {user ? getInitials(user.name) : 'U'}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-1 flex-col text-left leading-tight group-data-[collapsible=icon]:hidden">
                <span className="text-sm font-medium truncate">{user?.name ?? 'Admin'}</span>
                <span className="text-xs text-muted-foreground capitalize">{user?.role}</span>
              </div>
              <LogOut className="ml-auto h-4 w-4 text-muted-foreground group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />

      {/* Logout confirmation */}
      <AlertDialog open={showLogout} onOpenChange={setShowLogout}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Logout</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to log out? Any unsaved changes will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-[#1E2A4A] hover:bg-[#0D7C8F]"
              onClick={logout}
            >
              Yes, Log Out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sidebar>
  );
}
