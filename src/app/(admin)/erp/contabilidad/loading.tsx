export default function ContabilidadLoading() {
  return (
    <div className="max-w-7xl mx-auto pb-10 space-y-5 animate-pulse">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-56 bg-slate-200 rounded-lg" />
          <div className="h-3 w-80 bg-slate-100 rounded" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-36 bg-slate-100 rounded-xl" />
          <div className="h-9 w-36 bg-lilac-100 rounded-xl" />
        </div>
      </div>

      <div className="flex gap-2 overflow-hidden">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-9 w-28 bg-white border border-slate-100 rounded-xl shrink-0" />
        ))}
      </div>

      <div className="bg-white border border-slate-100 rounded-2xl p-5 space-y-3 shadow-2xs">
        <div className="h-8 w-full bg-lilac-50/70 rounded-lg" />
        {[1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="h-11 w-full bg-slate-50 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
