export default function GastosLoading() {
  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-pulse">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-52 bg-slate-200 rounded-lg" />
          <div className="h-3 w-80 bg-slate-100 rounded" />
        </div>
        <div className="h-9 w-40 bg-lilac-100 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-white border border-slate-100 rounded-2xl p-4 h-20" />
        ))}
      </div>
      <div className="bg-white border border-slate-100 rounded-2xl p-4 space-y-3">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="h-14 w-full bg-slate-50 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
