"use client";

import { useState, useTransition, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingCart,
  Plus,
  TrendingDown,
  Calendar,
  Tag,
  Stethoscope,
  GraduationCap,
  Building2,
  Filter,
  Paperclip,
  Receipt,
  ArrowRight,
  Link2,
  X,
  Search,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  FileCheck2,
  FileText,
  RotateCcw,
  Trash2,
  Download,
  Upload,
  Loader2,
  Eye,
  ZoomIn,
  ZoomOut,
  RotateCw,
  ExternalLink,
  Clock,
} from "lucide-react";
import { proxyStorageUrl } from "@/lib/storage-proxy";
import { FacturaRecibida } from "@/lib/expense-types";
import { getOfficialExpenseAccountName } from "@/lib/expense-accounts";
import {
  ExpenseArea,
  EXPENSE_AREA_CONFIG,
  resolveExpenseArea,
  resolveReceiptUrl,
  resolveFacturaSriClave,
  resolveExpenseAuthorization,
  cleanExpenseDescription,
  resolveExpenseDocType,
  cleanVisibleNotes,
  cleanDocNumberOnly,
  getExpenseDocTypeLabel,
  formatExpenseDocNumber,
} from "@/lib/expense-areas";
import { linkExpenseToFactura, deleteOrVoidExpense, importSriRecibidosAction, ignoreSriFacturaAction } from "./actions";
import DescargarSriButton from "./DescargarSriButton";
import NotasRetencionesSri from "./NotasRetencionesSri";
import { decodeSriFileBytes, parseSriRecibidosText, SriParseResult } from "@/lib/sri-recibidos-parser";
import StandardModal from "@/components/StandardModal";

const CATEGORY_COLORS: Record<string, string> = {
  // 6 Categorías oficiales
  "Insumo y Material":         "bg-lilac-100 text-lilac-800 border-lilac-200",
  "Suministro":                "bg-amber-100 text-amber-800 border-amber-200",
  "Activo fijo":               "bg-blue-100 text-blue-800 border-blue-200",
  "Servicio":                  "bg-teal-100 text-teal-800 border-teal-200",
  "Software y Licencias":      "bg-indigo-100 text-indigo-800 border-indigo-200",
  "Otros Gastos":              "bg-purple-100 text-purple-800 border-purple-200",

  // Históricas / Alias
  "Materiales e Instrumental": "bg-lilac-100 text-lilac-800 border-lilac-200",
  "Seguros y Suscripciones":   "bg-purple-100 text-purple-800 border-purple-200",
  "Arriendo":            "bg-blue-100 text-blue-700 border-blue-200",
  "Servicios básicos":   "bg-cyan-100 text-cyan-700 border-cyan-200",
  "Insumos dentales":    "bg-lilac-100 text-lilac-700 border-lilac-200",
  "Equipos":             "bg-indigo-100 text-indigo-700 border-indigo-200",
  "Salarios":            "bg-orange-100 text-orange-700 border-orange-200",
  "Publicidad":          "bg-pink-100 text-pink-700 border-pink-200",
  "Suministros oficina": "bg-amber-100 text-amber-700 border-amber-200",
  "Mantenimiento":       "bg-teal-100 text-teal-700 border-teal-200",
  "Otros":               "bg-gray-100 text-gray-600 border-gray-200",
};

function CategoryBadge({ category }: { category: string }) {
  const cls = CATEGORY_COLORS[category] ?? CATEGORY_COLORS["Otros"];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${cls}`}>
      <Tag size={10} />
      {category}
    </span>
  );
}

function AreaBadge({ area }: { area: ExpenseArea }) {
  const cfg = EXPENSE_AREA_CONFIG[area] || EXPENSE_AREA_CONFIG.clinica;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${cfg.badgeCls}`}>
      {area === "clinica" && <Stethoscope size={10} />}
      {area === "cursos" && <GraduationCap size={10} />}
      {area === "general" && <Building2 size={10} />}
      {cfg.shortLabel}
    </span>
  );
}

const PAYMENT_LABELS: Record<string, string> = {
  efectivo:        "Efectivo",
  transferencia:   "Transferencia",
  tarjeta:         "Tarjeta",
  tarjeta_credito: "Tarjeta",
  credito:         "Crédito",
  prestamo_accionistas: "Préstamo Accionistas",
};

interface Props {
  canEdit: boolean;
  activeMonth: string;
  monthLabel: string;
  activeAreaFilter: string;
  months: string[];
  monthlyClosedList: string[];
  annualClosedYearsList: number[];
  pendingFacturasMes: FacturaRecibida[];
  allAvailableFacturas: FacturaRecibida[];
  rawItems: any[];
  items: any[];
  totalMes: number;
  totalClinica: number;
  totalCursos: number;
  totalGeneral: number;
  totalIva: number;
}

export default function GastosListClient({
  canEdit,
  activeMonth,
  monthLabel,
  activeAreaFilter,
  months,
  monthlyClosedList,
  annualClosedYearsList,
  pendingFacturasMes,
  allAvailableFacturas,
  rawItems,
  items,
  totalMes,
  totalClinica,
  totalCursos,
  totalGeneral,
  totalIva,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const monthlyClosedSet = new Set(monthlyClosedList);
  const annualClosedYears = new Set(annualClosedYearsList);

  // Modal 1: Facturas SRI Pendientes del Mes + Importación manual de archivo SRI
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [pendingSearch, setPendingSearch] = useState("");
  const [showSriUploadPanel, setShowSriUploadPanel] = useState(false);
  const [showNotasRetenciones, setShowNotasRetenciones] = useState(false);
  const [sriRawText, setSriRawText] = useState<string>("");
  const [sriFileName, setSriFileName] = useState<string>("");
  const [sriParsePreview, setSriParsePreview] = useState<SriParseResult | null>(null);
  const [isImportingSri, setIsImportingSri] = useState(false);
  const [sriImportError, setSriImportError] = useState<string | null>(null);
  const [sriImportResult, setSriImportResult] = useState<{
    totalParsed: number;
    insertedPending: number;
    insertedLinked: number;
    unchanged: number;
    updated: number;
    skippedNonFactura: number;
    importedMonths: string[];
  } | null>(null);
  const sriFileInputRef = useRef<HTMLInputElement>(null);
  const [dismissedClaves, setDismissedClaves] = useState<Set<string>>(() => new Set());
  const [confirmAnnulTarget, setConfirmAnnulTarget] = useState<
    | { type: "ignore_sri"; factura: FacturaRecibida }
    | { type: "void_expense"; expense: any }
    | null
  >(null);
  const [isAnnuling, setIsAnnuling] = useState(false);
  const [annulError, setAnnulError] = useState<string | null>(null);

  const openConfirmAnnul = (
    target: { type: "ignore_sri"; factura: FacturaRecibida } | { type: "void_expense"; expense: any }
  ) => {
    setAnnulError(null);
    setConfirmAnnulTarget(target);
  };

  const closeConfirmAnnul = () => {
    if (isAnnuling) return;
    setConfirmAnnulTarget(null);
    setAnnulError(null);
  };

  const handleConfirmAnnul = async () => {
    if (!confirmAnnulTarget) return;
    setIsAnnuling(true);
    setAnnulError(null);

    if (confirmAnnulTarget.type === "ignore_sri") {
      const clave = confirmAnnulTarget.factura.clave_acceso;
      setSriImportError(null);
      const res = await ignoreSriFacturaAction(clave);
      setIsAnnuling(false);
      if (res?.success) {
        setDismissedClaves((prev) => new Set(prev).add(clave));
        setConfirmAnnulTarget(null);
        startTransition(() => {
          router.refresh();
        });
      } else {
        setAnnulError(res?.error || "No se pudo omitir la factura.");
      }
      return;
    }

    const res = await deleteOrVoidExpense(confirmAnnulTarget.expense.id);
    setIsAnnuling(false);
    if (res?.success) {
      setConfirmAnnulTarget(null);
      startTransition(() => {
        router.refresh();
      });
    } else {
      setAnnulError(res?.error || "No se pudo anular el gasto.");
    }
  };

  const handleSriFileSelected = async (file: File) => {
    setSriImportError(null);
    setSriImportResult(null);
    try {
      const buffer = await file.arrayBuffer();
      const text = decodeSriFileBytes(buffer);
      const parsed = parseSriRecibidosText(text);
      setSriFileName(file.name);
      setSriRawText(text);
      setSriParsePreview(parsed);
      if (parsed.rows.length === 0 && parsed.errors.length > 0) {
        setSriImportError(parsed.errors[0]);
      }
    } catch (err: any) {
      setSriImportError(err?.message || "No se pudo leer el archivo seleccionado.");
    }
  };

  const handleConfirmSriImport = async () => {
    if (!sriRawText.trim()) return;
    setIsImportingSri(true);
    setSriImportError(null);
    setSriImportResult(null);

    try {
      const res: any = await importSriRecibidosAction(sriRawText);
      if (res?.success) {
        setSriImportResult({
          totalParsed: res.totalParsed || 0,
          insertedPending: res.insertedPending || 0,
          insertedLinked: res.insertedLinked || 0,
          unchanged: res.unchanged || 0,
          updated: res.updated || 0,
          skippedNonFactura: res.skippedNonFactura || 0,
          importedMonths: res.importedMonths || [],
        });
        setSriRawText("");
        setSriFileName("");
        setSriParsePreview(null);
        if (sriFileInputRef.current) sriFileInputRef.current.value = "";
        startTransition(() => {
          router.refresh();
        });
      } else {
        setSriImportError(res?.error || "Error al importar las facturas del SRI.");
      }
    } catch (err: any) {
      setSriImportError(err?.message || "Error inesperado al importar el archivo SRI.");
    } finally {
      setIsImportingSri(false);
    }
  };

  // Modal 3: Visualizador Lightbox de Comprobante Adjunto
  const [previewReceipt, setPreviewReceipt] = useState<{
    url: string;
    fileName: string;
    supplierName: string;
    isPdf: boolean;
  } | null>(null);
  const [receiptZoom, setReceiptZoom] = useState(1);
  const [receiptRotation, setReceiptRotation] = useState(0);

  const handleReceiptZoomIn = () => setReceiptZoom((prev) => Math.min(prev + 0.25, 3));
  const handleReceiptZoomOut = () => setReceiptZoom((prev) => Math.max(prev - 0.25, 0.5));
  const handleReceiptRotate = () => setReceiptRotation((prev) => (prev + 90) % 360);
  const handleReceiptReset = () => {
    setReceiptZoom(1);
    setReceiptRotation(0);
  };

  // Filtros de la lista de gastos
  const [textSearch, setTextSearch] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState<string>("all");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>("all"); // "all" | "pagadas" | "pendientes"

  // Lista de gastos filtrados en tiempo real
  const displayedItems = useMemo(() => {
    return rawItems.filter((exp: any) => {
      const sriClave = resolveFacturaSriClave(exp);
      const hasSri = Boolean(sriClave);
      const docType = resolveExpenseDocType(exp);

      // 1. Filtro por Tipo de Comprobante
      if (docTypeFilter === "factura_sri" && !hasSri) return false;
      if (docTypeFilter === "factura" && docType !== "factura") return false;
      if (docTypeFilter === "nota_venta" && docType !== "nota_venta") return false;
      if (docTypeFilter === "sin_documento" && docType !== "sin_documento") return false;

      // 2. Filtro por Estado de Pago: Pagadas y No Pagadas (Pendientes)
      const isPaid = exp.payment_method !== "credito";
      if (paymentStatusFilter === "pagadas" && !isPaid) return false;
      if (paymentStatusFilter === "pendientes" && isPaid) return false;

      // 3. Búsqueda de texto libre
      if (textSearch.trim()) {
        const q = textSearch.toLowerCase().trim();
        const sup = (exp.supplier_name || "").toLowerCase();
        const ruc = (exp.supplier_ruc || "").toLowerCase();
        const doc = (exp.document_number || "").toLowerCase();
        const docLabel = getExpenseDocTypeLabel(exp).toLowerCase();
        const desc = (exp.description || "").toLowerCase();
        const cat = (exp.category || "").toLowerCase();
        const accName = getOfficialExpenseAccountName(exp.account_code, exp.account_name || exp.category).toLowerCase();
        const accCode = (exp.account_code || "").toLowerCase();
        const auth = (sriClave || resolveExpenseAuthorization(exp) || "").toLowerCase();
        const tot = String(exp.total || "");

        const matches =
          sup.includes(q) ||
          ruc.includes(q) ||
          doc.includes(q) ||
          docLabel.includes(q) ||
          desc.includes(q) ||
          cat.includes(q) ||
          accName.includes(q) ||
          accCode.includes(q) ||
          auth.includes(q) ||
          tot.includes(q);

        if (!matches) return false;
      }

      return true;
    });
  }, [rawItems, docTypeFilter, paymentStatusFilter, textSearch]);

  const hasActiveFilters =
    docTypeFilter !== "all" ||
    paymentStatusFilter !== "all" ||
    Boolean(textSearch.trim());

  const resetFilters = () => {
    setTextSearch("");
    setDocTypeFilter("all");
    setPaymentStatusFilter("all");
  };

  // Modal 2: Relacionar Factura SRI a un gasto existente
  const [linkingExpense, setLinkingExpense] = useState<any | null>(null);
  const [linkingSearch, setLinkingSearch] = useState("");
  const [isLinking, setIsLinking] = useState(false);
  const [linkingSuccess, setLinkingSuccess] = useState<string | null>(null);
  const [linkingError, setLinkingError] = useState<string | null>(null);

  const visiblePendingFacturas = pendingFacturasMes.filter((f) => !dismissedClaves.has(f.clave_acceso));
  const pendingCount = visiblePendingFacturas.length;

  // Facturas pendientes del mes filtradas por búsqueda
  const filteredPendingInvoices = visiblePendingFacturas.filter((f) => {
    if (!pendingSearch.trim()) return true;
    const q = pendingSearch.toLowerCase();
    return (
      (f.razon_social || "").toLowerCase().includes(q) ||
      (f.ruc_emisor || "").toLowerCase().includes(q) ||
      (f.numero_comprobante || "").toLowerCase().includes(q)
    );
  });

  // Facturas disponibles para relacionar
  const filteredAvailableFacturas = allAvailableFacturas.filter((f) => {
    if (!linkingSearch.trim()) return true;
    const q = linkingSearch.toLowerCase();
    return (
      (f.razon_social || "").toLowerCase().includes(q) ||
      (f.ruc_emisor || "").toLowerCase().includes(q) ||
      (f.numero_comprobante || "").toLowerCase().includes(q)
    );
  });

  // Ordenar sugerencias: coincidencias de RUC o nombre del proveedor arriba
  const sortedAvailableFacturas = [...filteredAvailableFacturas].sort((a, b) => {
    if (!linkingExpense) return 0;
    const expRuc = (linkingExpense.supplier_ruc || "").trim();
    const expName = (linkingExpense.supplier_name || "").toLowerCase().trim();
    const expDoc = cleanDocNumberOnly(linkingExpense.document_number);

    const aMatchRuc = expRuc && a.ruc_emisor === expRuc ? 3 : 0;
    const bMatchRuc = expRuc && b.ruc_emisor === expRuc ? 3 : 0;

    const aClean = cleanDocNumberOnly(a.numero_comprobante);
    const bClean = cleanDocNumberOnly(b.numero_comprobante);
    const aMatchDoc = expDoc && aClean && (aClean.includes(expDoc) || expDoc.includes(aClean)) ? 2 : 0;
    const bMatchDoc = expDoc && bClean && (bClean.includes(expDoc) || expDoc.includes(bClean)) ? 2 : 0;

    const aMatchName = expName && (a.razon_social || "").toLowerCase().includes(expName) ? 1 : 0;
    const bMatchName = expName && (b.razon_social || "").toLowerCase().includes(expName) ? 1 : 0;

    const aScore = aMatchRuc + aMatchDoc + aMatchName;
    const bScore = bMatchRuc + bMatchDoc + bMatchName;

    return bScore - aScore;
  });

  const handleLinkFactura = async (claveAcceso: string) => {
    if (!linkingExpense) return;
    setIsLinking(true);
    setLinkingError(null);

    const res = await linkExpenseToFactura(linkingExpense.id, claveAcceso);
    setIsLinking(false);

    if (res.success) {
      setLinkingSuccess("Factura vinculada exitosamente");
      setTimeout(() => {
        setLinkingExpense(null);
        setLinkingSuccess(null);
        startTransition(() => {
          router.refresh();
        });
      }, 700);
    } else {
      setLinkingError(res.error || "No se pudo vincular la factura");
    }
  };

  const [isExporting, setIsExporting] = useState(false);

  const handleExportExcel = async () => {
    try {
      setIsExporting(true);
      const XLSX = await import("xlsx");

      const rows = displayedItems.map((exp: any) => {
        const sriClave = resolveFacturaSriClave(exp);
        const docType = resolveExpenseDocType(exp);
        const docTypeLabel =
          (docType as string) === "factura_sri" || Boolean(sriClave)
            ? "Factura SRI"
            : docType === "nota_venta"
            ? "Nota de Venta"
            : docType === "factura"
            ? "Factura"
            : docType === "sin_documento"
            ? "Sin Comprobante"
            : exp.document_type || "Otro";

        const areaLabel =
          exp.resolvedArea === "clinica"
            ? "Clínica Dental"
            : exp.resolvedArea === "cursos"
            ? "Cursos / Educación"
            : exp.resolvedArea === "general"
            ? "General / Admin"
            : exp.resolvedArea || "General";

        return {
          "Fecha": exp.expense_date,
          "Proveedor / Razón Social": exp.supplier_name || "",
          "RUC Proveedor": exp.supplier_ruc || "",
          "Área": areaLabel,
          "Categoría": exp.category || "",
          "Tipo Comprobante": docTypeLabel,
          "N° Comprobante": cleanDocNumberOnly(exp.document_number) || "",
          "Clave SRI / Autorización": sriClave || resolveExpenseAuthorization(exp) || "",
          "Forma de Pago": PAYMENT_LABELS[exp.payment_method] || exp.payment_method || "",
          "Subtotal 0%": Number(exp.subtotal_0 || 0),
          "Subtotal 15%": Number(exp.subtotal_15 || 0),
          "Subtotal": Number(exp.subtotal || 0),
          "IVA": Number(exp.iva_amount || 0),
          "Total": Number(exp.total || 0),
          "Descripción / Detalle": cleanExpenseDescription(exp.description) || "",
          "Notas": cleanVisibleNotes(exp.notes),
        };
      });

      if (rows.length > 0) {
        const sumSub0 = displayedItems.reduce((s: number, e: any) => s + Number(e.subtotal_0 || 0), 0);
        const sumSub15 = displayedItems.reduce((s: number, e: any) => s + Number(e.subtotal_15 || 0), 0);
        const sumSub = displayedItems.reduce((s: number, e: any) => s + Number(e.subtotal || 0), 0);
        const sumIva = displayedItems.reduce((s: number, e: any) => s + Number(e.iva_amount || 0), 0);
        const sumTotal = displayedItems.reduce((s: number, e: any) => s + Number(e.total || 0), 0);

        rows.push({
          "Fecha": "TOTALES",
          "Proveedor / Razón Social": `${displayedItems.length} registro(s)`,
          "RUC Proveedor": "",
          "Área": "",
          "Categoría": "",
          "Tipo Comprobante": "",
          "N° Comprobante": "",
          "Clave SRI / Autorización": "",
          "Forma de Pago": "",
          "Subtotal 0%": sumSub0,
          "Subtotal 15%": sumSub15,
          "Subtotal": sumSub,
          "IVA": sumIva,
          "Total": sumTotal,
          "Descripción / Detalle": "",
          "Notas": "",
        });
      }

      const ws = XLSX.utils.json_to_sheet(rows);

      ws["!cols"] = [
        { wch: 12 }, // Fecha
        { wch: 34 }, // Proveedor
        { wch: 15 }, // RUC
        { wch: 18 }, // Área
        { wch: 22 }, // Categoría
        { wch: 18 }, // Tipo Comprobante
        { wch: 20 }, // N° Comprobante
        { wch: 52 }, // Clave SRI
        { wch: 16 }, // Forma de Pago
        { wch: 14 }, // Subtotal 0%
        { wch: 14 }, // Subtotal 15%
        { wch: 14 }, // Subtotal
        { wch: 12 }, // IVA
        { wch: 14 }, // Total
        { wch: 40 }, // Descripción
        { wch: 30 }, // Notas
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Gastos");

      const filterSuffix = paymentStatusFilter !== "all" ? `_${paymentStatusFilter}` : "";
      const monthPrefix = activeMonth === "all" ? "todos" : activeMonth;
      XLSX.writeFile(wb, `gastos_${monthPrefix}${filterSuffix}.xlsx`);
    } catch (err) {
      console.error("Error al exportar gastos a Excel:", err);
      alert("Hubo un error al generar el archivo Excel.");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShoppingCart size={20} className="text-lilac-600 shrink-0" />
          <h1 className="text-xl font-bold text-ink-900">Gastos / Compras</h1>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canEdit && (
            <Link
              href="/erp/gastos/nuevo"
              className="flex items-center gap-1.5 text-xs bg-lilac-600 hover:bg-lilac-700 text-white px-3.5 py-1.5 rounded-xl transition-colors font-semibold shadow-sm"
            >
              <Plus size={15} />
              <span>Registrar Gasto / Compra</span>
            </Link>
          )}
        </div>
      </div>

      {/* Selector de mes */}
      <div className="flex items-center gap-2">
        <Calendar size={15} className="text-ink-400 shrink-0" />
        <div className="flex gap-1 overflow-x-auto pb-1">
          {/* Opción Todos antes del mes en curso */}
          <Link
            href={`/erp/gastos?month=all${activeAreaFilter !== "all" ? `&area=${activeAreaFilter}` : ""}`}
            className={`shrink-0 px-3 py-1 rounded-lg text-xs transition-colors flex items-center justify-center font-semibold ${
              activeMonth === "all"
                ? "bg-lilac-600 text-white font-bold shadow-xs"
                : "bg-white border border-lilac-200 text-ink-600 hover:bg-lilac-50"
            }`}
          >
            Todos
          </Link>

          {months.map((m) => {
            const yearNum = Number(m.split("-")[0]);
            const isAnnualClosed = annualClosedYears.has(yearNum);
            const isMonthlyClosed = monthlyClosedSet.has(m);
            const isSelected = m === activeMonth;
            const [y, mo] = m.split("-").map(Number);
            const label = new Date(y, mo - 1, 1).toLocaleDateString("es-EC", { month: "short", year: "2-digit" });

            let pillStyle = "bg-white border border-lilac-200 text-ink-600 hover:bg-lilac-50";
            let badgeText = null;

            if (isAnnualClosed) {
              badgeText = "🏢 ANUAL";
              pillStyle = isSelected
                ? "bg-orange-600 text-white font-bold ring-2 ring-orange-400 shadow-sm"
                : "bg-orange-100 border border-orange-300 text-orange-950 hover:bg-orange-200 font-semibold";
            } else if (isMonthlyClosed) {
              badgeText = "🔒 CERRADO";
              pillStyle = isSelected
                ? "bg-yellow-500 text-white font-bold ring-2 ring-yellow-300 shadow-sm"
                : "bg-yellow-100 border border-yellow-300 text-yellow-950 hover:bg-yellow-200 font-semibold";
            } else if (isSelected) {
              pillStyle = "bg-lilac-600 text-white font-medium";
            }

            return (
              <Link
                key={m}
                href={`/erp/gastos?month=${m}${activeAreaFilter !== "all" ? `&area=${activeAreaFilter}` : ""}`}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-xs transition-colors flex flex-col items-center justify-center leading-tight ${pillStyle}`}
              >
                {badgeText && (
                  <span className={`text-[8px] font-bold tracking-tight uppercase leading-none mb-0.5 ${
                    isSelected ? "text-white opacity-90" : isAnnualClosed ? "text-orange-800" : "text-yellow-800"
                  }`}>
                    {badgeText}
                  </span>
                )}
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Tarjetas de Desglose por Destino */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-2xl p-3 border border-lilac-100 shadow-xs">
          <div className="text-[10px] font-bold text-ink-400 uppercase tracking-wider">
            {activeMonth === "all" ? "Total Gastos" : "Total Mes"}
          </div>
          <div className="text-xl font-black text-red-600 mt-0.5">${totalMes.toFixed(2)}</div>
          <div className="text-[10px] text-ink-400 mt-0.5">IVA: ${totalIva.toFixed(2)}</div>
        </div>

        <div className="bg-white rounded-2xl p-3 border border-teal-100 shadow-xs">
          <div className="text-[10px] font-bold text-teal-700 uppercase tracking-wider flex items-center gap-1">
            <Stethoscope size={11} /> Clínica Dental
          </div>
          <div className="text-xl font-black text-teal-900 mt-0.5">${totalClinica.toFixed(2)}</div>
          <div className="text-[10px] text-teal-600 mt-0.5">
            {totalMes > 0 ? `${((totalClinica / totalMes) * 100).toFixed(0)}% del total` : "0%"}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3 border border-indigo-100 shadow-xs">
          <div className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider flex items-center gap-1">
            <GraduationCap size={11} /> Cursos / Educación
          </div>
          <div className="text-xl font-black text-indigo-900 mt-0.5">${totalCursos.toFixed(2)}</div>
          <div className="text-[10px] text-indigo-600 mt-0.5">
            {totalMes > 0 ? `${((totalCursos / totalMes) * 100).toFixed(0)}% del total` : "0%"}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3 border border-amber-100 shadow-xs">
          <div className="text-[10px] font-bold text-amber-700 uppercase tracking-wider flex items-center gap-1">
            <Building2 size={11} /> General / Admin
          </div>
          <div className="text-xl font-black text-amber-900 mt-0.5">${totalGeneral.toFixed(2)}</div>
          <div className="text-[10px] text-amber-600 mt-0.5">
            {totalMes > 0 ? `${((totalGeneral / totalMes) * 100).toFixed(0)}% del total` : "0%"}
          </div>
        </div>
      </div>

      {/* Barra de Filtros Compacta en una sola línea */}
      <div className="bg-white p-2 rounded-2xl border border-lilac-200/80 shadow-xs flex items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto text-xs">
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Buscador más grande y cómodo */}
          <div className="relative w-44 sm:w-60 md:w-72">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              value={textSearch}
              onChange={(e) => setTextSearch(e.target.value)}
              placeholder="Buscar gasto, proveedor, RUC, factura..."
              className="w-full pl-8 pr-6 py-1.5 text-xs rounded-xl border border-lilac-200 bg-lilac-50/20 focus:bg-white focus:outline-none focus:ring-1 focus:ring-lilac-400 text-ink-900 transition-all placeholder:text-ink-400"
            />
            {textSearch && (
              <button
                type="button"
                onClick={() => setTextSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Combo: Estado de Pago (Pagadas y No Pagadas) */}
          <select
            value={paymentStatusFilter}
            onChange={(e) => setPaymentStatusFilter(e.target.value)}
            className="text-xs bg-white border border-lilac-200 rounded-xl px-2.5 py-1.5 text-ink-700 font-semibold focus:outline-none focus:ring-1 focus:ring-lilac-400 shadow-2xs"
          >
            <option value="all">Estado: Todos</option>
            <option value="pagadas">Pagadas</option>
            <option value="pendientes">No Pagadas (Pendientes)</option>
          </select>

          {/* Combo: Tipo de Comprobante */}
          <select
            value={docTypeFilter}
            onChange={(e) => setDocTypeFilter(e.target.value)}
            className="text-xs bg-white border border-lilac-200 rounded-xl px-2.5 py-1.5 text-ink-700 font-semibold focus:outline-none focus:ring-1 focus:ring-lilac-400 shadow-2xs"
          >
            <option value="all">Comprobantes</option>
            <option value="factura_sri">Factura SRI</option>
            <option value="factura">Factura</option>
            <option value="nota_venta">Nota de Venta</option>
            <option value="sin_documento">Sin Comprobante</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-1 rounded-xl transition shadow-2xs shrink-0"
              title="Restablecer filtros"
            >
              <RotateCcw size={11} /> Limpiar
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto shrink-0 pl-1">
          <span className="text-[11px] text-ink-400 font-medium whitespace-nowrap hidden sm:inline">
            {displayedItems.length} de {rawItems.length}
          </span>

          {/* Botón Descargar Excel */}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isExporting || displayedItems.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-white border border-lilac-200 hover:bg-lilac-50 text-ink-700 transition shadow-2xs disabled:opacity-50 cursor-pointer"
            title="Descargar reporte en Excel (.xlsx)"
          >
            {isExporting ? (
              <Loader2 size={12} className="animate-spin text-lilac-600" />
            ) : (
              <Download size={12} className="text-lilac-600" />
            )}
            <span className="hidden sm:inline">Descargar Excel</span>
            <span className="sm:hidden">Excel</span>
          </button>

          {/* Botón Facturas Pendientes SRI */}
          <button
            type="button"
            onClick={() => setIsPendingModalOpen(true)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition shadow-xs whitespace-nowrap shrink-0 ${
              pendingCount > 0
                ? "bg-purple-50 hover:bg-purple-100 text-purple-950 border border-purple-300 ring-2 ring-purple-200/60"
                : "bg-gray-50 hover:bg-gray-100 text-gray-500 border border-gray-200 cursor-pointer"
            }`}
            title={
              pendingCount > 0
                ? `${pendingCount} facturas del SRI de este mes pendientes por registrar`
                : "No hay facturas SRI pendientes en este mes"
            }
          >
            <Receipt size={13} className={pendingCount > 0 ? "text-purple-700" : "text-gray-400"} />
            <span>Facturas SRI</span>
            <span
              className={`inline-flex items-center justify-center px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                pendingCount > 0
                  ? "bg-rose-500 text-white shadow-xs animate-pulse"
                  : "bg-gray-200 text-gray-600"
              }`}
            >
              {pendingCount}
            </span>
          </button>
        </div>
      </div>

      {/* Lista de Gastos */}
      <div className="bg-white border border-lilac-100 rounded-2xl overflow-hidden shadow-sm">
        {displayedItems.length === 0 ? (
          <div className="py-16 text-center text-ink-500">
            <TrendingDown size={36} className="text-lilac-200 mx-auto mb-3" />
            <p className="text-sm">No se encontraron gastos para los criterios seleccionados.</p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-lilac-600 hover:underline text-xs font-semibold mt-2 inline-block"
              >
                Restablecer filtros
              </button>
            ) : canEdit && (
              <Link href="/erp/gastos/nuevo" className="text-lilac-600 hover:underline text-sm font-medium mt-1 inline-block">
                Registrar un gasto
              </Link>
            )}
          </div>
        ) : (
          <div className="divide-y divide-lilac-50">
            {displayedItems.map((exp: any) => {
              const sriClave = resolveFacturaSriClave(exp);
              const hasSriFactura = Boolean(sriClave);
              const docType = resolveExpenseDocType(exp);
              const receiptUrl = resolveReceiptUrl(exp);
              const formattedDoc = formatExpenseDocNumber(exp);
              const areaKey: ExpenseArea = (exp.resolvedArea || resolveExpenseArea(exp) || "clinica") as ExpenseArea;
              const areaConfig = EXPENSE_AREA_CONFIG[areaKey] || EXPENSE_AREA_CONFIG.clinica;
              const areaLabel = areaKey === "general" ? "General / Admin" : areaConfig.label;
              return (
                <div
                  key={exp.id}
                  className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-lilac-50/30 transition-colors group"
                >
                  <Link
                    href={`/erp/gastos/${exp.id}`}
                    className="flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-ink-900 truncate">{exp.supplier_name}</span>

                      {/* Estado SRI / Relacionar Factura (solo Factura) / Tipo de comprobante */}
                      {hasSriFactura ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-md font-bold shadow-2xs"
                          title={`Factura SRI vinculada (Clave: ${sriClave})`}
                        >
                          <CheckCircle2 size={11} className="text-emerald-600" />
                          <span>SRI</span>
                        </span>
                      ) : docType === "factura" ? (
                        canEdit ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setLinkingExpense(exp);
                              setLinkingSearch(exp.supplier_name || "");
                              setLinkingError(null);
                              setLinkingSuccess(null);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 hover:border-indigo-300 px-2.5 py-0.5 rounded-md transition shadow-2xs cursor-pointer"
                            title="Vincular este gasto con una factura electrónica del SRI"
                          >
                            <Link2 size={11} className="text-indigo-600" />
                            <span>Relacionar Factura</span>
                          </button>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md shadow-2xs"
                            title="Comprobante tipo Factura"
                          >
                            <FileText size={11} className="text-blue-500" />
                            <span>Factura</span>
                          </span>
                        )
                      ) : docType === "nota_venta" ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-md shadow-2xs"
                          title="Nota de Venta (Régimen RIMPE Negocio Popular)"
                        >
                          <FileText size={11} className="text-amber-600" />
                          <span>Nota de Venta</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-300 px-2 py-0.5 rounded-md shadow-2xs"
                          title="Gasto Directo / Sin Comprobante Fiscal"
                        >
                          <Receipt size={11} className="text-slate-500" />
                          <span>Sin Comprobante</span>
                        </span>
                      )}

                      {/* Estado de Pago junto al SRI: Pagada o Pendiente */}
                      {exp.payment_method === "credito" ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] bg-amber-50 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded-md font-bold shadow-2xs"
                          title="Gasto en Cuentas por Pagar (Pendiente de Pago)"
                        >
                          <Clock size={10} className="text-amber-600" />
                          <span>Pendiente</span>
                        </span>
                      ) : exp.payment_method === "prestamo_accionistas" ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] bg-purple-50 text-purple-900 border border-purple-300 px-1.5 py-0.5 rounded-md font-bold shadow-2xs"
                          title="Gasto financiado con Préstamo de Accionistas (Pasivo 2.1.05.01)"
                        >
                          <span>🤝 Accionista</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded-md font-bold shadow-2xs"
                          title={`Pago liquidado (${PAYMENT_LABELS[exp.payment_method] || exp.payment_method})`}
                        >
                          <CheckCircle2 size={10} className="text-emerald-600" />
                          <span>Pagada</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-ink-500">
                      <span className="font-medium text-ink-600">
                        {new Date(exp.expense_date + "T12:00:00").toLocaleDateString("es-EC", { day: "numeric", month: "short" })}
                      </span>
                      {formattedDoc && (
                        <span className="font-mono text-ink-500">{formattedDoc}</span>
                      )}
                      <span className="text-ink-300">·</span>
                      <span className="text-ink-500 font-medium">
                        {PAYMENT_LABELS[exp.payment_method] ?? exp.payment_method}
                      </span>
                      {(() => {
                        const accCode = exp.account_code;
                        const accName = getOfficialExpenseAccountName(accCode, exp.account_name || exp.category);
                        if (!accName) return null;
                        return (
                          <>
                            <span className="text-ink-300">·</span>
                            <span className="text-ink-600 font-medium">{accName}</span>
                            {accCode && (
                              <span className="text-[10px] font-mono text-ink-400">({accCode})</span>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    {cleanExpenseDescription(exp.description) && (
                      <p className="text-xs text-ink-400 mt-0.5 truncate">{cleanExpenseDescription(exp.description)}</p>
                    )}
                  </Link>

                  <div className="text-right shrink-0 flex items-center gap-2 sm:gap-2.5">
                    {/* Botón de Comprobante digital adjunto (solo icono de clip) */}
                    {receiptUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const proxied = proxyStorageUrl(receiptUrl);
                          const name = receiptUrl.split("/").pop()?.split("?")[0] || "comprobante";
                          const isPdf = Boolean(
                            receiptUrl.toLowerCase().includes(".pdf") ||
                            receiptUrl.toLowerCase().includes("application/pdf")
                          );
                          setReceiptZoom(1);
                          setReceiptRotation(0);
                          setPreviewReceipt({
                            url: proxied,
                            fileName: name,
                            supplierName: exp.supplier_name || "Gasto",
                            isPdf,
                          });
                        }}
                        className="inline-flex items-center justify-center w-7 h-7 text-lilac-700 hover:text-lilac-900 bg-lilac-50 hover:bg-lilac-100 border border-lilac-200 rounded-lg transition shadow-2xs cursor-pointer shrink-0"
                        title="Ver comprobante de respaldo (PDF o foto)"
                      >
                        <Paperclip size={13} className="text-lilac-600" />
                      </button>
                    )}

                    {/* Área a la derecha, en el medio entre Comprobante y Precio */}
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border shadow-2xs ${areaConfig.badgeCls}`}
                      title={`Área del gasto: ${areaLabel}`}
                    >
                      {areaKey === "clinica" && <Stethoscope size={11} className="text-teal-600" />}
                      {areaKey === "cursos" && <GraduationCap size={11} className="text-indigo-600" />}
                      {areaKey === "general" && <Building2 size={11} className="text-amber-600" />}
                      <span>{areaLabel}</span>
                    </span>

                    <div>
                      <div className="font-extrabold text-red-600 text-sm">${Number(exp.total).toFixed(2)}</div>
                      {Number(exp.iva_amount) > 0 && (
                        <div className="text-[11px] text-ink-400 font-medium">IVA: ${Number(exp.iva_amount).toFixed(2)}</div>
                      )}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openConfirmAnnul({ type: "void_expense", expense: exp });
                        }}
                        className="text-ink-300 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition cursor-pointer"
                        title="Eliminar / Anular gasto (si tiene factura SRI vinculada, volverá a pendiente)"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── MODAL 1: FACTURAS SRI PENDIENTES DEL MES ── */}
      {isPendingModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-lilac-200 shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Header Modal */}
            <div className="px-5 py-4 border-b border-lilac-100 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-2 bg-gradient-to-r from-lilac-50/70 via-indigo-50/40 to-teal-50/50">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-lilac-600 text-white flex items-center justify-center shadow-xs shrink-0">
                  <Receipt size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-ink-950 flex items-center gap-2 flex-wrap">
                    <span>Facturas SRI Recibidas Pendientes</span>
                    <span className="bg-lilac-600 text-white text-[10px] px-2 py-0.5 rounded-full font-black">
                      {pendingCount}
                    </span>
                  </h3>
                  <p className="text-xs text-ink-500">
                    Facturas descargadas del SRI correspondientes a <b className="text-ink-800 capitalize">{monthLabel}</b>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-start gap-2 sm:shrink-0">
                {canEdit && <DescargarSriButton activeMonth={activeMonth} />}
                <button
                  type="button"
                  onClick={() => setShowNotasRetenciones((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    showNotasRetenciones
                      ? "bg-lilac-600 text-white border-lilac-600 shadow-xs"
                      : "bg-white hover:bg-lilac-50 text-lilac-800 border-lilac-300 shadow-2xs"
                  }`}
                >
                  <span>Notas y retenciones</span>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSriUploadPanel((v) => !v);
                      setSriImportError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      showSriUploadPanel
                        ? "bg-lilac-600 text-white border-lilac-600 shadow-xs"
                        : "bg-white hover:bg-lilac-50 text-lilac-800 border-lilac-300 shadow-2xs"
                    }`}
                  >
                    <Upload size={13} />
                    <span>{showSriUploadPanel ? "Ocultar carga manual" : "Importar archivo SRI"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPendingModalOpen(false)}
                  className="p-1.5 text-ink-400 hover:text-ink-700 hover:bg-white rounded-xl transition"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Notas de crédito, de débito y retenciones recibidas del mes */}
            {showNotasRetenciones && (
              <div className="px-5 py-3.5 border-b border-lilac-100 bg-white">
                <NotasRetencionesSri activeMonth={activeMonth} canEdit={canEdit} />
              </div>
            )}

            {/* Panel de Importación Manual desde archivo SRI (.txt / .tsv / .csv) */}
            {showSriUploadPanel && canEdit && (
              <div className="px-5 py-3.5 border-b border-lilac-100 bg-lilac-50/40 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-ink-900">
                      Cargar reporte manual descargado del portal SRI (.txt / .tsv / .csv)
                    </p>
                    <p className="text-[11px] text-ink-500">
                      Solo agrega documentos nuevos en estado <b>pendiente</b>; los que ya existen iguales no se reemplazan.
                    </p>
                  </div>
                  <div className="shrink-0">
                    <input
                      ref={sriFileInputRef}
                      type="file"
                      accept=".txt,.tsv,.csv,text/plain,text/tab-separated-values,text/csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSriFileSelected(f);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => sriFileInputRef.current?.click()}
                      disabled={isImportingSri}
                      className="inline-flex items-center gap-1.5 bg-white hover:bg-lilac-100/60 border border-lilac-300 text-lilac-900 px-3 py-1.5 rounded-xl text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
                    >
                      <Upload size={13} className="text-lilac-600" />
                      <span>{sriFileName ? "Cambiar archivo" : "Seleccionar archivo SRI"}</span>
                    </button>
                  </div>
                </div>

                {sriImportError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl flex items-center gap-2 font-medium">
                    <AlertCircle size={14} className="text-red-600 shrink-0" />
                    <span>{sriImportError}</span>
                  </div>
                )}

                {sriParsePreview && sriParsePreview.rows.length > 0 && (
                  <div className="bg-white border border-lilac-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <div className="font-bold text-ink-900 flex items-center gap-1.5 flex-wrap">
                        <FileText size={13} className="text-lilac-600 shrink-0" />
                        <span className="truncate max-w-[260px]">{sriFileName}</span>
                        <span className="bg-lilac-100 text-lilac-900 px-2 py-0.5 rounded-full text-[10px] font-black">
                          {sriParsePreview.rows.length} factura(s)
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-500 flex items-center gap-3 flex-wrap">
                        <span>
                          Total acumulado:{" "}
                          <b className="font-mono text-ink-900">
                            ${sriParsePreview.rows.reduce((s, r) => s + r.total, 0).toFixed(2)}
                          </b>
                        </span>
                        {sriParsePreview.skippedNonFactura > 0 && (
                          <span>· {sriParsePreview.skippedNonFactura} otro(s) comprobante(s) omitido(s)</span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleConfirmSriImport}
                      disabled={isImportingSri}
                      className="inline-flex items-center justify-center gap-1.5 bg-lilac-600 hover:bg-lilac-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-xs transition shrink-0 cursor-pointer"
                    >
                      {isImportingSri ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          <span>Importando...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={13} />
                          <span>Confirmar e Importar</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {sriImportResult && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs rounded-xl space-y-1.5">
                    <div className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      <span>Importación SRI completada ({sriImportResult.totalParsed} leídas)</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-emerald-900">
                      <span>✅ <b>{sriImportResult.insertedPending}</b> nueva(s) en pendiente</span>
                      <span>⏭️ <b>{sriImportResult.unchanged}</b> ya existían iguales (sin reemplazar)</span>
                      {sriImportResult.insertedLinked > 0 && (
                        <span>🔗 <b>{sriImportResult.insertedLinked}</b> ya registradas en gastos</span>
                      )}
                      {sriImportResult.updated > 0 && (
                        <span>🔄 <b>{sriImportResult.updated}</b> pendiente(s) actualizadas</span>
                      )}
                      {sriImportResult.skippedNonFactura > 0 && (
                        <span>ℹ️ <b>{sriImportResult.skippedNonFactura}</b> de otro tipo omitidas</span>
                      )}
                    </div>
                    {sriImportResult.importedMonths.length > 0 &&
                      activeMonth !== "all" &&
                      !sriImportResult.importedMonths.includes(activeMonth) && (
                        <div className="pt-1 flex items-center gap-2 flex-wrap text-[11px]">
                          <span className="text-amber-800 font-semibold">
                            Las facturas importadas pertenecen a otro mes:
                          </span>
                          {sriImportResult.importedMonths.map((m) => (
                            <Link
                              key={m}
                              href={`/erp/gastos?month=${m}${activeAreaFilter !== "all" ? `&area=${activeAreaFilter}` : ""}`}
                              onClick={() => setIsPendingModalOpen(false)}
                              className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100 px-2 py-0.5 rounded-lg font-bold transition"
                            >
                              <span>Ir a {m}</span>
                              <ArrowRight size={11} />
                            </Link>
                          ))}
                        </div>
                      )}
                  </div>
                )}
              </div>
            )}

            {/* Buscador interno */}
            <div className="p-3 border-b border-lilac-100 bg-white">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  type="text"
                  value={pendingSearch}
                  onChange={(e) => setPendingSearch(e.target.value)}
                  placeholder="Buscar por proveedor, RUC o número de comprobante..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-lilac-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-lilac-400 bg-lilac-50/30 font-medium"
                />
              </div>
            </div>

            {/* Listado de Facturas */}
            <div className="overflow-y-auto p-4 space-y-2.5 flex-1">
              {filteredPendingInvoices.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {filteredPendingInvoices.map((fac) => (
                    <div
                      key={fac.clave_acceso}
                      className="bg-white border border-lilac-100 rounded-xl p-3 flex flex-col justify-between shadow-2xs hover:border-lilac-300 transition"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-xs font-bold text-ink-900 leading-tight">
                            {fac.razon_social || "Proveedor"}
                          </span>
                          <span className="text-xs font-mono font-black text-ink-950 shrink-0">
                            ${Number(fac.total || 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[10px] text-ink-400 font-mono mt-1 flex items-center justify-between">
                          <span>#{fac.numero_comprobante || "N/A"}</span>
                          <span>{fac.fecha_emision}</span>
                        </div>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-lilac-50 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-ink-400 font-mono truncate max-w-[110px]">
                          RUC: {fac.ruc_emisor}
                        </span>
                        {canEdit && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isAnnuling}
                              onClick={() => openConfirmAnnul({ type: "ignore_sri", factura: fac })}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:text-rose-900 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-1 rounded-lg transition disabled:opacity-50 cursor-pointer"
                              title="Marcar como anulada u omitida para que no vuelva a aparecer como pendiente"
                            >
                              <Trash2 size={11} />
                              <span>Anulada</span>
                            </button>
                            <Link
                              href={`/erp/gastos/nuevo?factura=${fac.clave_acceso}`}
                              onClick={() => setIsPendingModalOpen(false)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-lilac-700 hover:text-lilac-900 bg-lilac-50 hover:bg-lilac-100 px-2.5 py-1 rounded-lg transition"
                            >
                              <span>Registrar Gasto</span>
                              <ArrowRight size={12} />
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-12 text-center text-ink-400 space-y-2">
                  <CheckCircle2 size={32} className="text-emerald-500 mx-auto opacity-70" />
                  <p className="text-xs font-medium">
                    {pendingCount === 0
                      ? `No hay facturas electrónicas SRI pendientes de registrar para ${monthLabel}.`
                      : "No se encontraron facturas que coincidan con la búsqueda."}
                  </p>
                  {pendingCount === 0 && canEdit && !showSriUploadPanel && (
                    <button
                      type="button"
                      onClick={() => setShowSriUploadPanel(true)}
                      className="mt-2 inline-flex items-center gap-1.5 bg-lilac-50 hover:bg-lilac-100 text-lilac-800 border border-lilac-200 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      <Upload size={13} />
                      <span>Cargar archivo manual del SRI (.txt / .csv)</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Footer Modal */}
            <div className="px-5 py-3 border-t border-lilac-100 bg-lilac-50/40 flex justify-end">
              <button
                type="button"
                onClick={() => setIsPendingModalOpen(false)}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-white border border-lilac-200 text-ink-700 hover:bg-lilac-100 transition"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 2: RELACIONAR FACTURA SRI CON GASTO EXISTENTE ── */}
      {linkingExpense && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-indigo-200 shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Header Modal */}
            <div className="px-5 py-4 border-b border-indigo-100 flex items-center justify-between bg-gradient-to-r from-indigo-50/80 to-purple-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                  <Link2 size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ink-950">
                    Relacionar Factura Electrónica SRI
                  </h3>
                  <p className="text-xs text-ink-500">
                    Vincula este gasto ya registrado con una factura recibida del SRI
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLinkingExpense(null)}
                className="p-1.5 text-ink-400 hover:text-ink-700 hover:bg-white rounded-xl transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Resumen del Gasto que se va a vincular */}
            <div className="px-5 py-3 bg-indigo-50/30 border-b border-indigo-100 flex items-center justify-between flex-wrap gap-2 text-xs">
              <div>
                <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider block">Gasto Seleccionado</span>
                <span className="font-bold text-ink-900">{linkingExpense.supplier_name}</span>
                {linkingExpense.supplier_ruc && (
                  <span className="text-ink-500 font-mono text-[11px] ml-1.5">({linkingExpense.supplier_ruc})</span>
                )}
                {linkingExpense.document_number && (
                  <span className="text-ink-500 font-mono text-[11px] ml-1.5">{formatExpenseDocNumber(linkingExpense)}</span>
                )}
              </div>
              <div className="text-right">
                <span className="text-[10px] text-ink-400 block">{linkingExpense.expense_date}</span>
                <span className="font-mono font-black text-red-600 text-sm">
                  ${Number(linkingExpense.total).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Mensajes de feedback */}
            {linkingSuccess && (
              <div className="m-3 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2 font-medium">
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                <span>{linkingSuccess}</span>
              </div>
            )}
            {linkingError && (
              <div className="m-3 p-2.5 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl flex items-center gap-2 font-medium">
                <AlertCircle size={15} className="text-red-600 shrink-0" />
                <span>{linkingError}</span>
              </div>
            )}

            {/* Buscador de facturas */}
            <div className="p-3 border-b border-indigo-100 bg-white">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  type="text"
                  value={linkingSearch}
                  onChange={(e) => setLinkingSearch(e.target.value)}
                  placeholder="Buscar factura por RUC, nombre de proveedor o comprobante..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-indigo-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-indigo-50/20 font-medium"
                />
              </div>
            </div>

            {/* Listado de facturas SRI disponibles */}
            <div className="overflow-y-auto p-4 space-y-2 flex-1">
              {sortedAvailableFacturas.length > 0 ? (
                sortedAvailableFacturas.map((fac) => {
                  const isRucMatch = linkingExpense.supplier_ruc && fac.ruc_emisor === linkingExpense.supplier_ruc;
                  const cleanExpDoc = cleanDocNumberOnly(linkingExpense.document_number);
                  const cleanFacDoc = cleanDocNumberOnly(fac.numero_comprobante);
                  const isDocMatch = Boolean(
                    cleanExpDoc && cleanFacDoc && (cleanFacDoc.includes(cleanExpDoc) || cleanExpDoc.includes(cleanFacDoc))
                  );

                  return (
                    <div
                      key={fac.clave_acceso}
                      className={`p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                        isRucMatch || isDocMatch
                          ? "bg-emerald-50/50 border-emerald-300 ring-1 ring-emerald-200"
                          : "bg-white border-indigo-100 hover:border-indigo-300"
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-ink-900 truncate">
                            {fac.razon_social || "Proveedor"}
                          </span>
                          {(isRucMatch || isDocMatch) && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.2 rounded-full">
                              <Sparkles size={9} /> Coincidencia sugerida
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-ink-500 font-mono flex items-center gap-3 mt-0.5 flex-wrap">
                          <span>RUC: {fac.ruc_emisor}</span>
                          <span>#{fac.numero_comprobante || "N/A"}</span>
                          <span>{fac.fecha_emision}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="text-xs font-mono font-black text-ink-950">
                            ${Number(fac.total || 0).toFixed(2)}
                          </div>
                          {Number(fac.iva || 0) > 0 && (
                            <div className="text-[10px] text-ink-400 font-mono">
                              IVA: ${Number(fac.iva).toFixed(2)}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={isLinking}
                          onClick={() => handleLinkFactura(fac.clave_acceso)}
                          className="inline-flex items-center gap-1 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-3 py-1.5 rounded-xl shadow-xs transition"
                        >
                          <Link2 size={12} />
                          <span>Vincular</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-12 text-center text-ink-400 space-y-1">
                  <p className="text-xs font-medium">No hay facturas SRI disponibles que coincidan con la búsqueda.</p>
                  <p className="text-[11px] text-ink-400">Todas las facturas descargadas ya están vinculadas o no coinciden.</p>
                </div>
              )}
            </div>

            {/* Footer Modal */}
            <div className="px-5 py-3 border-t border-indigo-100 bg-indigo-50/40 flex justify-end">
              <button
                type="button"
                onClick={() => setLinkingExpense(null)}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-white border border-indigo-200 text-ink-700 hover:bg-indigo-100 transition"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Visualizador Lightbox de Comprobante Adjunto */}
      {previewReceipt && (
        <div
          className="fixed inset-0 z-50 bg-ink-950/85 backdrop-blur-xs flex flex-col p-3 sm:p-6"
          onClick={() => setPreviewReceipt(null)}
        >
          {/* Barra superior de herramientas del popup */}
          <div
            className="flex items-center justify-between bg-ink-900/95 text-white px-4 py-2.5 rounded-2xl mb-3 shadow-xl border border-ink-800 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Paperclip size={15} className="text-lilac-300 shrink-0" />
              <div className="min-w-0">
                <span className="text-xs font-bold text-white block truncate max-w-[180px] sm:max-w-md">
                  {previewReceipt.supplierName}
                </span>
                <span className="text-[10px] text-ink-400 font-mono block truncate max-w-[180px] sm:max-w-md">
                  {previewReceipt.fileName}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {!previewReceipt.isPdf && (
                <>
                  <button
                    type="button"
                    onClick={handleReceiptZoomIn}
                    className="p-1.5 hover:bg-ink-800 rounded-lg text-ink-200 hover:text-white transition cursor-pointer"
                    title="Acercar (+)"
                  >
                    <ZoomIn size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={handleReceiptZoomOut}
                    className="p-1.5 hover:bg-ink-800 rounded-lg text-ink-200 hover:text-white transition cursor-pointer"
                    title="Alejar (-)"
                  >
                    <ZoomOut size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={handleReceiptRotate}
                    className="p-1.5 hover:bg-ink-800 rounded-lg text-ink-200 hover:text-white transition cursor-pointer"
                    title="Girar 90°"
                  >
                    <RotateCw size={16} />
                  </button>
                  {(receiptZoom !== 1 || receiptRotation !== 0) && (
                    <button
                      type="button"
                      onClick={handleReceiptReset}
                      className="text-[11px] px-2 py-1 bg-ink-800 hover:bg-ink-700 text-ink-200 rounded-md transition cursor-pointer"
                    >
                      Restablecer
                    </button>
                  )}
                </>
              )}
              <a
                href={previewReceipt.url}
                download={previewReceipt.fileName}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 bg-ink-800 hover:bg-ink-700 text-white rounded-lg transition"
                title="Descargar comprobante"
              >
                <Download size={14} />
                <span className="hidden sm:inline">Descargar</span>
              </a>
              <a
                href={previewReceipt.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center p-1.5 bg-ink-800 hover:bg-ink-700 text-ink-200 hover:text-white rounded-lg transition"
                title="Abrir en pestaña nueva"
              >
                <ExternalLink size={15} />
              </a>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                className="p-1.5 hover:bg-red-600/80 rounded-lg text-ink-300 hover:text-white transition ml-1 cursor-pointer"
                title="Cerrar (Esc)"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Área visualizadora del popup */}
          <div
            className="flex-1 overflow-auto flex items-center justify-center p-2"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPreviewReceipt(null);
            }}
          >
            {previewReceipt.isPdf ? (
              <div className="w-full h-full max-w-5xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                <iframe
                  src={previewReceipt.url}
                  title="Visor PDF Comprobante"
                  className="w-full h-full min-h-[70vh] border-0"
                />
              </div>
            ) : (
              <img
                src={previewReceipt.url}
                alt="Comprobante en tamaño completo"
                style={{
                  transform: `scale(${receiptZoom}) rotate(${receiptRotation}deg)`,
                  transition: "transform 0.15s ease-out",
                }}
                className="max-h-[85vh] max-w-[90vw] object-contain rounded-lg shadow-2xl cursor-default"
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </div>
        </div>
      )}

      <StandardModal
        isOpen={Boolean(confirmAnnulTarget)}
        onClose={closeConfirmAnnul}
        title={
          confirmAnnulTarget?.type === "ignore_sri"
            ? "Marcar Factura como Anulada"
            : "Anular / Eliminar Gasto"
        }
        subtitle={
          confirmAnnulTarget?.type === "ignore_sri"
            ? "Omitir comprobante pendiente del SRI"
            : "Esta acción revertirá el asiento si aplica"
        }
        icon={<Trash2 size={18} className="text-rose-600" />}
        maxWidth="max-w-md"
        loading={isAnnuling}
        loadingText="Procesando anulación..."
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <button
              type="button"
              onClick={closeConfirmAnnul}
              disabled={isAnnuling}
              className="px-4 py-2 rounded-xl border border-lilac-200 bg-white text-ink-600 hover:bg-lilac-50 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmAnnul}
              disabled={isAnnuling}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {isAnnuling ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              <span>
                {confirmAnnulTarget?.type === "ignore_sri"
                  ? "Confirmar Anulada"
                  : "Confirmar Anulación"}
              </span>
            </button>
          </div>
        }
      >
        {confirmAnnulTarget?.type === "ignore_sri" ? (
          <div className="space-y-3 text-xs text-ink-600">
            <p className="leading-relaxed">
              ¿Deseas marcar esta factura del SRI como <span className="font-semibold text-rose-700">anulada/omitida</span>?
            </p>
            <div className="rounded-2xl border border-lilac-100 bg-lilac-50/40 p-3 space-y-1">
              <div className="font-semibold text-ink-900">
                {confirmAnnulTarget.factura.razon_social || "Proveedor"}
              </div>
              <div className="text-ink-500 font-mono">
                {confirmAnnulTarget.factura.numero_comprobante
                  ? `Factura #${confirmAnnulTarget.factura.numero_comprobante}`
                  : confirmAnnulTarget.factura.clave_acceso}
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-lilac-100 text-ink-700 font-semibold">
                <span>RUC: {confirmAnnulTarget.factura.ruc_emisor || "—"}</span>
                <span>${Number(confirmAnnulTarget.factura.total || 0).toFixed(2)}</span>
              </div>
            </div>
            <p className="text-[11px] text-ink-400">
              Dejará de aparecer en pendientes del SRI y no volverá a listarse en futuras cargas.
            </p>
          </div>
        ) : confirmAnnulTarget?.type === "void_expense" ? (
          <div className="space-y-3 text-xs text-ink-600">
            <p className="leading-relaxed">
              ¿Estás seguro de anular/eliminar este gasto?
            </p>
            <div className="rounded-2xl border border-lilac-100 bg-lilac-50/40 p-3 space-y-1">
              <div className="font-semibold text-ink-900">
                {confirmAnnulTarget.expense.supplier_name}
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-lilac-100 text-ink-700 font-semibold">
                <span>Total del gasto</span>
                <span>${Number(confirmAnnulTarget.expense.total || 0).toFixed(2)}</span>
              </div>
            </div>
            <p className="text-[11px] text-ink-400">
              Si tiene una factura SRI vinculada, volverá automáticamente a estar pendiente de registro.
            </p>
          </div>
        ) : null}

        {annulError && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{annulError}</span>
          </div>
        )}
      </StandardModal>
    </div>
  );
}
