export default function ErpLoading() {
  return (
    <div className="max-w-6xl mx-auto pb-10 space-y-5 animate-pulse">
      {/* Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-lilac-100 shrink-0" />
          <div className="space-y-2">
            <div className="h-6 w-52 bg-slate-200 rounded-lg" />
            <div className="h-3 w-72 bg-slate-100 rounded-md" />
          </div>
        </div>
        <div className="h-9 w-36 bg-lilac-100 rounded-xl shrink-0" />
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-white border border-slate-100 rounded-2xl p-4 shadow-2xs flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-100 shrink-0" />
            <div className="space-y-1.5 flex-1">
              <div className="h-3 w-20 bg-slate-100 rounded-md" />
              <div className="h-5 w-14 bg-slate-200 rounded-md" />
            </div>
          </div>
        ))}
      </div>

      {/* Main Content Card */}
      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-2xs space-y-3">
        <div className="h-9 w-full bg-slate-100 rounded-xl" />
        {[1, 2, 3, 4, 5, 6].map((row) => (
          <div key={row} className="h-12 w-full bg-slate-50 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
