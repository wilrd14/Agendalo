import { Bar, PageSkeleton } from "@/components/dashboard/page-skeleton";

export default function BillingLoading() {
  return (
    <PageSkeleton title="Facturación">
      <Bar className="mb-4 h-6 w-40" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="space-y-4 border border-border bg-card p-5 sm:p-6">
            <Bar className="h-6 w-20" />
            <Bar className="h-4 w-44" />
            <Bar className="h-16 w-56 max-w-full" />
            <div className="space-y-2.5 border-t border-border pt-5">
              {Array.from({ length: 5 }, (_, j) => (
                <Bar key={j} className="h-4 w-3/4" />
              ))}
            </div>
            <Bar className="h-11 w-full" />
          </div>
        ))}
      </div>
    </PageSkeleton>
  );
}
