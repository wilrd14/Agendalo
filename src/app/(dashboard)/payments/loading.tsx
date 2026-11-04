import { Bar, PageSkeleton, RowsSkeleton } from "@/components/dashboard/page-skeleton";

export default function PaymentsLoading() {
  return (
    <PageSkeleton title="Pagos">
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-3 bg-card p-4">
            <Bar className="h-4 w-24" />
            <Bar className="h-9 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <Bar className="mb-4 h-10 w-full sm:w-80" />
      <div className="bg-card px-4">
        <RowsSkeleton rows={6} />
      </div>
    </PageSkeleton>
  );
}
