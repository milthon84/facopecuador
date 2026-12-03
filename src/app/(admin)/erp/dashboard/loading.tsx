export default function DashboardLoading() {
  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-6 animate-pulse">
      <div className="bg-white px-4 py-3 rounded-2xl border border-lilac-100 flex flex-wrap items-center justify-between gap-3">
        <div className="h-7 w-36 bg-slate-200 rounded-lg" />
        <div className="flex items-center gap-2">
          <div className="h-8 w-52 bg-lilac-50 rounded-xl" />
          <div className="h-8 w-40 bg-slate-100 rounded-xl" />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-white border border-slate-100 rounded-2xl p-4 space-y-2 shadow-2xs">
            <div className="h-3 w-24 bg-slate-100 rounded" />
            <div className="h-7 w-28 bg-slate-200 rounded-lg" />
            <div className="h-3 w-20 bg-slate-100 rounded" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-100 rounded-2xl p-5 h-72 space-y-3">
          <div className="h-5 w-44 bg-slate-200 rounded" />
          <div className="h-12 bg-slate-50 rounded-xl" />
          <div className="h-12 bg-slate-50 rounded-xl" />
          <div className="h-12 bg-slate-50 rounded-xl" />
        </div>
        <div className="bg-white border border-slate-100 rounded-2xl p-5 h-72 space-y-3">
          <div className="h-5 w-44 bg-slate-200 rounded" />
          <div className="h-12 bg-slate-50 rounded-xl" />
          <div className="h-12 bg-slate-50 rounded-xl" />
          <div className="h-12 bg-slate-50 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
