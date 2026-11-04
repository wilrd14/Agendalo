import { Bar, PageSkeleton, RowsSkeleton } from "@/components/dashboard/page-skeleton";

export default function ServicesLoading() {
  return (
    <PageSkeleton title="Servicios">
      <div className="mb-6 flex items-end justify-between gap-4">
        <Bar className="h-4 w-56 max-w-full" />
        <Bar className="h-10 w-36" />
      </div>
      <div className="bg-card px-4">
        <RowsSkeleton rows={5} />
      </div>
    </PageSkeleton>
  );
}
