import { Bar, PageSkeleton, RowsSkeleton } from "@/components/dashboard/page-skeleton";

export default function EmployeesLoading() {
  return (
    <PageSkeleton title="Empleados">
      <div className="mb-6 flex items-end justify-between gap-4">
        <Bar className="h-4 w-48 max-w-full" />
        <Bar className="h-10 w-36" />
      </div>
      <div className="bg-card px-4">
        <RowsSkeleton rows={3} />
      </div>
    </PageSkeleton>
  );
}
