export default function FacturacionLoading() {
  return (
    <div className="max-w-5xl mx-auto space-y-4 animate-pulse">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-56 bg-slate-200 rounded-lg" />
          <div className="h-3 w-72 bg-slate-100 rounded" />
        </div>
        <div className="h-9 w-36 bg-lilac-100 rounded-xl" />
      </div>
      <div className="h-9 w-full bg-white border border-slate-100 rounded-xl" />
      <div className="h-12 w-full bg-white border border-slate-100 rounded-2xl" />
      <div className="bg-white border border-slate-100 rounded-2xl p-4 space-y-3">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="h-14 w-full bg-slate-50 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
