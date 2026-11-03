import { Bar, PageSkeleton, RowsSkeleton } from "@/components/dashboard/page-skeleton";

export default function ClientsLoading() {
  return (
    <PageSkeleton title="Clientes">
      <Bar className="mb-4 h-10 w-full sm:w-80" />
      <div className="bg-card px-4">
        <RowsSkeleton rows={6} />
      </div>
    </PageSkeleton>
  );
}
