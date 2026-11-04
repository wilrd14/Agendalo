import { Bar, PageSkeleton, RowsSkeleton } from "@/components/dashboard/page-skeleton";

export default function AppointmentsLoading() {
  return (
    <PageSkeleton title="Citas">
      <div className="mb-6 flex flex-wrap gap-1">
        {Array.from({ length: 5 }, (_, i) => (
          <Bar key={i} className="h-9 w-24" />
        ))}
      </div>
      <Bar className="h-5 w-56" />
      <RowsSkeleton rows={6} />
    </PageSkeleton>
  );
}
