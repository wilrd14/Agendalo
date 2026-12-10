import { Bar, PageSkeleton } from "@/components/dashboard/page-skeleton";

export default function CalendarLoading() {
  return (
    <PageSkeleton title="Calendario" wide>
      <Bar className="mb-6 h-10 w-72 max-w-full" />
      <div className="grid grid-cols-1 gap-px bg-border lg:grid-cols-7">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="bg-background lg:min-h-80">
            <div className="bg-muted px-3 py-2">
              <Bar className="h-10 w-12" />
            </div>
            <div className="p-1.5">
              <Bar className="h-16 w-full" />
            </div>
          </div>
        ))}
      </div>
    </PageSkeleton>
  );
}
