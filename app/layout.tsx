import './globals.css';
import { SiteGate } from './components/MaintenanceGates';
import MaintenanceWatcher from './components/MaintenanceWatcher';
import PageTitle from './components/PageTitle';

// Fallback tab title; PageTitle swaps in the page-specific one (e.g. "Dashboard | Central Operations Portal").
export const metadata = { title: 'Central Operations Portal' };

// Every page runs the maintenance check (a live database read, and the login cookie for developers) in this layout.
// Without this, pages like "/" get pre-built as static and then crash at runtime with DYNAMIC_SERVER_USAGE.
export const dynamic = 'force-dynamic';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen w-full bg-neutral-950 text-neutral-100 select-none antialiased">
        <SiteGate>{children}</SiteGate>
        <MaintenanceWatcher />
        <PageTitle />
      </body>
    </html>
  );
}