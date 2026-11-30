
import { PortalLayout } from '@/components/layout/portal-layout';
import AdminSidebar from '@/components/layout/admin-sidebar';
import { SidebarInset } from '@/components/ui/sidebar';
import { FollowUpReminderPopup } from '@/components/followups/reminder-popup';
import { AutoAlumni } from '@/components/students/auto-alumni';
import { UiLockGuard } from '@/components/layout/ui-lock-guard';
import { ExportAuditLogger } from '@/components/layout/export-audit-logger';

export default function AdminPortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalLayout>
      <AdminSidebar />
      <SidebarInset className="flex flex-col min-h-screen bg-background min-w-0 overflow-x-hidden">
        {children}
      </SidebarInset>
      {/* Follow-up reminders pop up on whichever admin page is open */}
      <FollowUpReminderPopup />
      {/* Class 12 students move to Alumni once their academic year is over */}
      <AutoAlumni />
      {/* Unfreezes the page if a closed popup leaves it locked */}
      <UiLockGuard />
      {/* Every file download is recorded as an "Export" in the Audit Trail */}
      <ExportAuditLogger />
    </PortalLayout>
  );
}
