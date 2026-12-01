import Providers from '@/components/dashboard/Providers';
import Shell from '@/components/dashboard/Shell';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <Shell>{children}</Shell>
    </Providers>
  );
}
