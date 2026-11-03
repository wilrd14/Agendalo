import { Bar, PageSkeleton, RowsSkeleton } from "@/components/dashboard/page-skeleton";

export default function OverviewLoading() {
  return (
    <PageSkeleton>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-4 bg-card p-6 md:p-8 lg:col-span-7">
          <Bar className="h-5 w-28" />
          <Bar className="h-16 w-4/5 md:h-20" />
          <Bar className="h-10 w-3/5" />
          <Bar className="h-12 w-2/5" />
        </div>
        <div className="lg:col-span-5">
          <Bar className="h-5 w-32" />
          <RowsSkeleton rows={4} />
        </div>
      </div>
    </PageSkeleton>
  );
}
