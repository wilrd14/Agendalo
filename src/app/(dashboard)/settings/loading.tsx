import { Bar, PageSkeleton } from "@/components/dashboard/page-skeleton";

export default function SettingsLoading() {
  return (
    <PageSkeleton title="Configuración">
      <div className="space-y-10">
        {Array.from({ length: 3 }, (_, i) => (
          <div
            key={i}
            className="grid gap-4 border-t border-foreground pt-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10"
          >
            <div className="space-y-2">
              <Bar className="h-6 w-44" />
              <Bar className="h-4 w-56 max-w-full" />
            </div>
            <div className="space-y-5 bg-card p-4 sm:p-6">
              <Bar className="h-10 w-full" />
              <Bar className="h-10 w-full" />
              <Bar className="h-10 w-2/3" />
            </div>
          </div>
        ))}
      </div>
    </PageSkeleton>
  );
}
