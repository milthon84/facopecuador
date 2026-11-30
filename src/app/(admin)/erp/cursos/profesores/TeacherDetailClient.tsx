"use client";

import { useState, useRef, useMemo } from "react";
import { 
  Award, GraduationCap, Calendar, FileText, Pencil, ArrowLeft, Mail, Phone, 
  UserCheck, ExternalLink, Download, CheckCircle2, X, Stethoscope, Search,
  Clock, AlertCircle, DollarSign, Filter, CheckCircle, Landmark, Copy, Check,
  ChevronDown, ChevronUp, Receipt
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { proxyStorageUrl } from "@/lib/storage-proxy";

interface AssignedAppointment {
  id: string;
  starts_at: string;
  ends_at: string;
  status: "scheduled" | "attended" | "no_show" | "cancelled" | string;
  reason?: string | null;
  patient?: any;
  dental_consultation?: any;
  invoice?: {
    id: string;
    invoice_number: string;
    total: number;
    sri_status: string;
  } | null;
}

interface Props {
  teacher: any;
  assignedCourses: any[];
  assignedClasses: any[];
  assignedAppointments?: AssignedAppointment[];
  billedTotal?: number;
  clinicBilledTotal?: number;
  coursesBilledTotal?: number;
  canEdit: boolean;
  editMode: boolean;
  updateTeacherAction: (formData: FormData) => Promise<void>;
}

const formatDateES = (d: string) => {
  if (!d) return "";
  return new Date(d + "T12:00:00").toLocaleDateString("es-EC", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
};

const formatDateTimeES = (isoStr: string) => {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  return d.toLocaleDateString("es-EC", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat("es-EC", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(amount || 0);
};

// Helper para calcular fechas iniciales (por defecto último mes / 30 días)
const getInitialDates = () => {
  const now = new Date();
  const past30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const formatDate = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  return {
    start: formatDate(past30),
    end: formatDate(now),
  };
};

export default function TeacherDetailClient({
  teacher,
  assignedCourses = [],
  assignedClasses = [],
  assignedAppointments = [],
  billedTotal = 0,
  clinicBilledTotal = 0,
  coursesBilledTotal = 0,
  canEdit,
  editMode,
  updateTeacherAction,
}: Props) {
  const isDoctor = teacher.is_doctor ?? true;
  const isTeacher = teacher.is_teacher ?? true;

  // Determinar pestaña inicial según roles
  const defaultTab = isDoctor ? "atenciones" : "cursos";
  const [activeTab, setActiveTab] = useState<"atenciones" | "cursos" | "clases">(defaultTab);
  
  // Filtro de rango de fechas (por defecto: Último Mes)
  const initialDates = useMemo(() => getInitialDates(), []);
  const [datePreset, setDatePreset] = useState<"last_month" | "this_month" | "previous_month" | "all" | "custom">("last_month");
  const [startDate, setStartDate] = useState<string>(initialDates.start);
  const [endDate, setEndDate] = useState<string>(initialDates.end);

  // Filtros en pestaña de atenciones
  const [apptStatusFilter, setApptStatusFilter] = useState<string>("all");
  const [apptSearch, setApptSearch] = useState<string>("");

  // Modal de edición
  const [isEditingModalOpen, setIsEditingModalOpen] = useState(editMode);
  const [editIsDoctor, setEditIsDoctor] = useState(isDoctor);
  const [editIsTeacher, setEditIsTeacher] = useState(isTeacher);
  const [editDocNumber, setEditDocNumber] = useState(teacher.document_number || "");
  const [editBankId, setEditBankId] = useState(teacher.bank_account_id || "");
  const [editBankOpen, setEditBankOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const router = useRouter();

  const totalClassesCount = assignedClasses.length;

  // Aplicar presets de fecha
  const applyPreset = (preset: "last_month" | "this_month" | "previous_month" | "all" | "custom") => {
    setDatePreset(preset);
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");

    if (preset === "last_month") {
      const past30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      setStartDate(`${past30.getFullYear()}-${pad(past30.getMonth() + 1)}-${pad(past30.getDate())}`);
      setEndDate(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
    } else if (preset === "this_month") {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      setStartDate(`${first.getFullYear()}-${pad(first.getMonth() + 1)}-01`);
      setEndDate(`${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`);
    } else if (preset === "previous_month") {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      setStartDate(`${first.getFullYear()}-${pad(first.getMonth() + 1)}-01`);
      setEndDate(`${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`);
    }
  };

  // Rango de fechas activo
  const dateRange = useMemo(() => {
    if (datePreset === "all") return null;
    const start = new Date(startDate + "T00:00:00");
    const end = new Date(endDate + "T23:59:59");
    return { start, end };
  }, [datePreset, startDate, endDate]);

  // Citas filtradas por fecha
  const dateFilteredAppointments = useMemo(() => {
    if (!dateRange) return assignedAppointments;
    return assignedAppointments.filter((a) => {
      if (!a.starts_at) return false;
      const d = new Date(a.starts_at);
      return d >= dateRange.start && d <= dateRange.end;
    });
  }, [assignedAppointments, dateRange]);

  // Cursos filtrados por fecha
  const dateFilteredCourses = useMemo(() => {
    return assignedCourses.map((c: any) => {
      let periodBilled = Number(c.billed_total || 0);
      let periodInvoicesCount = Number(c.invoices_count || 0);
      if (dateRange && Array.isArray(c.invoices) && c.invoices.length > 0) {
        const filteredInvs = c.invoices.filter((inv: any) => {
          if (!inv.created_at) return true;
          const invDate = new Date(inv.created_at);
          return invDate >= dateRange.start && invDate <= dateRange.end;
        });
        periodBilled = filteredInvs.reduce((sum: number, inv: any) => sum + (Number(inv.total) || 0), 0);
        periodInvoicesCount = filteredInvs.length;
      }
      return {
        ...c,
        periodBilled,
        periodInvoicesCount,
      };
    });
  }, [assignedCourses, dateRange]);

  // Cálculos financieros dinámicos en el período
  const clinicBilledInPeriod = useMemo(() => {
    return dateFilteredAppointments.reduce((sum, a) => {
      const invTotal = Number(a.invoice?.total || 0);
      return sum + invTotal;
    }, 0);
  }, [dateFilteredAppointments]);

  const coursesBilledInPeriod = useMemo(() => {
    return dateFilteredCourses.reduce((sum, c) => sum + (Number(c.periodBilled ?? c.billed_total ?? 0)), 0);
  }, [dateFilteredCourses]);

  const totalBilledInPeriod = clinicBilledInPeriod + coursesBilledInPeriod;
  const attendedInPeriod = dateFilteredAppointments.filter((a) => a.status === "attended").length;

  // Filtrado final de citas por estado y texto de búsqueda
  const filteredAppointments = useMemo(() => {
    return dateFilteredAppointments.filter((appt) => {
      if (apptStatusFilter !== "all" && appt.status !== apptStatusFilter) {
        return false;
      }
      if (apptSearch.trim()) {
        const q = apptSearch.toLowerCase();
        const p = Array.isArray(appt.patient) ? appt.patient[0] : appt.patient;
        const pName = p?.full_name?.toLowerCase() || "";
        const pPhone = p?.phone?.toLowerCase() || "";
        const pDoc = p?.document_number?.toLowerCase() || "";
        const reason = appt.reason?.toLowerCase() || "";
        return pName.includes(q) || pPhone.includes(q) || pDoc.includes(q) || reason.includes(q);
      }
      return true;
    });
  }, [dateFilteredAppointments, apptStatusFilter, apptSearch]);

  // Exportar a CSV / Excel con codificación UTF-8 BOM
  const handleExportCSV = () => {
    if (activeTab === "atenciones") {
      if (filteredAppointments.length === 0) return;
      const headers = [
        "Fecha",
        "Hora",
        "Paciente",
        "Identificacion",
        "Telefono",
        "Motivo_Consulta",
        "Estado_Cita",
        "Ficha_Clinica",
        "Nro_Factura_SRI",
        "Monto_Facturado"
      ];
      const rows = filteredAppointments.map((a) => {
        const dt = new Date(a.starts_at);
        const p = Array.isArray(a.patient) ? a.patient[0] : a.patient;
        const billed = Number(a.invoice?.total || 0);
        const hasFicha = Array.isArray(a.dental_consultation)
          ? a.dental_consultation.length > 0
          : !!a.dental_consultation;
        return [
          `"${dt.toLocaleDateString("es-EC")}"`,
          `"${dt.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" })}"`,
          `"${(p?.full_name || "").replace(/"/g, '""')}"`,
          `"${p?.document_number || ""}"`,
          `"${p?.phone || ""}"`,
          `"${(a.reason || "").replace(/"/g, '""')}"`,
          `"${a.status}"`,
          `"${hasFicha ? "Registrada" : "No registrada"}"`,
          `"${a.invoice?.invoice_number || "Sin facturar"}"`,
          `"${billed > 0 ? `$${billed.toFixed(2)}` : "$0.00"}"`
        ].join(",");
      });

      const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeName = (teacher.full_name || "especialista").replace(/[^a-zA-Z0-9]/g, "_");
      link.setAttribute("href", url);
      link.setAttribute("download", `atenciones_${safeName}_${startDate}_${endDate}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } else if (activeTab === "cursos") {
      if (assignedCourses.length === 0) return;
      const headers = [
        "Curso",
        "Rol_Docente",
        "Estado",
        "Fecha_Inicio",
        "Fecha_Fin",
        "Alumnos_Matriculados",
        "Facturas_Emitidas",
        "Total_Facturado"
      ];
      const rows = (dateFilteredCourses || assignedCourses).map((c: any) => {
        const billed = Number(c.periodBilled ?? c.billed_total ?? 0);
        return [
          `"${(c.cursos?.name || "").replace(/"/g, '""')}"`,
          `"${c.role || "Docente"}"`,
          `"${c.cursos?.status || ""}"`,
          `"${c.cursos?.start_date || ""}"`,
          `"${c.cursos?.end_date || ""}"`,
          `"${c.student_count || 0}"`,
          `"${c.invoices_count || 0}"`,
          `"${billed > 0 ? `$${billed.toFixed(2)}` : "$0.00"}"`
        ].join(",");
      });

      const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeName = (teacher.full_name || "especialista").replace(/[^a-zA-Z0-9]/g, "_");
      link.setAttribute("href", url);
      link.setAttribute("download", `cursos_${safeName}_${startDate}_${endDate}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
  };

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      setPreviewPhotoUrl(URL.createObjectURL(file));
    }
  }

  async function handleUpdateSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editIsDoctor && !editIsTeacher) {
      setModalError("Debes seleccionar al menos un rol (Atención a Pacientes o Profesor / Cursos).");
      return;
    }
    setLoading(true);
    setModalError(null);
    const formData = new FormData(e.currentTarget);
    try {
      await updateTeacherAction(formData);
      setIsEditingModalOpen(false);
      router.refresh();
    } catch (err: any) {
      console.error(err);
      setModalError(err?.message || "Error al actualizar especialista.");
    } finally {
      setLoading(false);
    }
  }

  const APPT_STATUS_BADGES: Record<string, { cls: string; label: string }> = {
    attended: {
      cls: "text-emerald-700 bg-emerald-50 border-emerald-200",
      label: "Atendida",
    },
    scheduled: {
      cls: "text-lilac-700 bg-lilac-50 border-lilac-200",
      label: "Agendada",
    },
    no_show: {
      cls: "text-amber-700 bg-amber-50 border-amber-200",
      label: "No asistió",
    },
    cancelled: {
      cls: "text-red-700 bg-red-50 border-red-200",
      label: "Cancelada",
    },
  };

  function renderApptStatusBadge(status: string) {
    const cfg = APPT_STATUS_BADGES[status];
    if (!cfg) return null;
    return (
      <span className={`inline-block px-2.5 py-0.5 text-[10px] font-bold border rounded-full ${cfg.cls}`}>
        {cfg.label}
      </span>
    );
  }

  function renderApptBilling(appt: any, align: "left" | "right" = "right") {
    const inv = appt.invoice;
    const billed = Number(inv?.total || 0);
    if (inv && billed > 0) {
      return (
        <div className={`space-y-0.5 ${align === "left" ? "text-left" : "text-right"}`}>
          <div className="font-extrabold text-xs sm:text-sm text-emerald-800">
            {formatCurrency(billed)}
          </div>
          <Link
            href={`/erp/facturacion/${inv.id}`}
            className="inline-flex items-center gap-1 text-[10px] text-lilac-700 hover:text-lilac-900 font-mono underline break-all"
            title="Ver factura electrónica SRI"
          >
            <span>#{inv.invoice_number}</span>
          </Link>
        </div>
      );
    }
    if (appt.status === "attended") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200">
          Por facturar
        </span>
      );
    }
    return <span className="text-[11px] text-ink-400 italic">Sin facturar</span>;
  }

  function renderApptFicha(appt: any, hasFicha: boolean) {
    if (hasFicha) {
      return (
        <Link
          href={`/erp/citas/${appt.id}/atencion`}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg hover:bg-emerald-100 transition"
        >
          <CheckCircle size={12} />
          <span>Ficha Registrada</span>
        </Link>
      );
    }
    if (appt.status === "attended") {
      return (
        <Link
          href={`/erp/citas/${appt.id}/atencion`}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg hover:bg-amber-100 transition"
        >
          <span>Pendiente de Ficha</span>
        </Link>
      );
    }
    return <span className="text-[11px] text-ink-400 italic">—</span>;
  }

  return (
    <div className="max-w-6xl mx-auto pb-12 space-y-5 sm:space-y-6 w-full min-w-0">
      {/* Botón Volver */}
      <Link 
        href="/erp/cursos/profesores" 
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-600 hover:text-ink-900 transition-colors bg-white px-3.5 py-1.5 rounded-xl border border-lilac-100 shadow-2xs w-fit"
      >
        <ArrowLeft size={14} />
        <span>Volver al Directorio de Especialistas</span>
      </Link>

      {/* Ficha Principal del Especialista & Tarjetas KPI */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6 items-start">
        {/* Columna Izquierda: Ficha de Especialista, Hoja de Vida y Datos Bancarios */}
        <div className="md:col-span-1 space-y-4 min-w-0">
          <div className="card p-5 bg-white border border-lilac-100 shadow-sm rounded-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-lilac-50 pb-2">
              <span className="text-xs font-bold text-ink-400 uppercase tracking-wider">Ficha de Especialista</span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditIsDoctor(teacher.is_doctor ?? true);
                    setEditIsTeacher(teacher.is_teacher ?? true);
                    setModalError(null);
                    setIsEditingModalOpen(true);
                  }}
                  className="text-xs text-lilac-700 hover:text-lilac-800 font-bold flex items-center gap-1 cursor-pointer bg-lilac-50 border border-lilac-200 px-2.5 py-1 rounded-xl transition"
                >
                  <Pencil size={12} />
                  <span>Editar Perfil</span>
                </button>
              )}
            </div>

            <div className="flex items-start gap-3">
              {/* Foto con lápiz overlay interactivo */}
              <div
                onClick={() => {
                  if (canEdit) {
                    setEditIsDoctor(teacher.is_doctor ?? true);
                    setEditIsTeacher(teacher.is_teacher ?? true);
                    setModalError(null);
                    setIsEditingModalOpen(true);
                  }
                }}
                className={`relative group shrink-0 ${canEdit ? "cursor-pointer" : ""}`}
                title={canEdit ? "Haz clic para cambiar foto de perfil" : ""}
              >
                {teacher.photo_url ? (
                  <img
                    src={proxyStorageUrl(teacher.photo_url)}
                    alt={teacher.full_name}
                    loading="lazy"
                    className="w-16 h-16 rounded-2xl object-cover border border-lilac-200 shadow-2xs transition group-hover:brightness-95"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-lilac-50 border border-lilac-200 flex items-center justify-center text-lilac-600 font-bold shrink-0 transition group-hover:bg-lilac-100">
                    <UserCheck size={28} />
                  </div>
                )}

                {canEdit && (
                  <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-lg bg-white border border-lilac-200 text-ink-700 shadow-xs flex items-center justify-center group-hover:bg-lilac-600 group-hover:text-white group-hover:border-lilac-600 transition-all">
                    <Pencil size={11} />
                  </div>
                )}
              </div>

              <div className="space-y-1.5 min-w-0 flex-1">
                <h1 className="text-base font-bold text-ink-950 leading-snug">{teacher.full_name}</h1>
                {teacher.specialty && (
                  <div className="text-xs text-ink-600 font-medium">
                    {teacher.specialty}
                  </div>
                )}

                {/* Badges de Roles */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {isDoctor && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                      <Stethoscope size={11} /> Atención a Pacientes
                    </span>
                  )}
                  {isTeacher && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-lilac-800 bg-lilac-50 border border-lilac-200 px-2 py-0.5 rounded-md">
                      <GraduationCap size={11} /> Profesor / Cursos
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-lilac-50 space-y-2 text-xs text-ink-700">
              {teacher.document_number && (
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-ink-400 font-medium">Cédula / RUC:</span>
                  <span className="font-mono font-semibold text-ink-900 bg-slate-100 px-2 py-0.5 rounded text-[11px] break-all">{teacher.document_number}</span>
                </div>
              )}
              {teacher.phone && (
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-ink-400 font-medium">Teléfono:</span>
                  <span className="font-semibold text-ink-900">{teacher.phone}</span>
                </div>
              )}
              {teacher.email && (
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-ink-400 font-medium">Correo:</span>
                  <span className="font-semibold text-lilac-900 underline break-all text-right">{teacher.email}</span>
                </div>
              )}
            </div>
          </div>

          {/* Tarjeta Hoja de Vida (CV) - Entre Ficha del Especialista y Datos Bancarios */}
          <div className="card p-5 bg-white border border-lilac-100 rounded-3xl shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-lilac-50 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
                  <FileText size={15} />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-ink-900">Hoja de Vida (CV)</h3>
                  <p className="text-[10px] text-ink-500">Documento profesional</p>
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setIsEditingModalOpen(true)}
                  className="text-xs text-lilac-700 hover:text-lilac-800 font-bold flex items-center gap-1 cursor-pointer bg-lilac-50 border border-lilac-200 px-2 py-0.5 rounded-lg transition"
                >
                  <Pencil size={11} />
                  <span>{teacher.cv_url ? "Actualizar" : "Subir"}</span>
                </button>
              )}
            </div>

            {teacher.cv_url ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between p-2.5 bg-amber-50/40 border border-amber-200/60 rounded-xl">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText size={17} className="text-amber-600 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-ink-900 block truncate">Documento de Hoja de Vida</span>
                      <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1">
                        <CheckCircle2 size={11} /> Archivo registrado
                      </span>
                    </div>
                  </div>
                </div>
                <a
                  href={proxyStorageUrl(teacher.cv_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-1.5 bg-lilac-50 hover:bg-lilac-100 text-lilac-700 text-xs px-3.5 py-2 rounded-xl transition font-bold border border-lilac-200 shadow-2xs"
                >
                  <Download size={13} />
                  <span>Ver / Descargar Hoja de Vida (CV)</span>
                </a>
              </div>
            ) : (
              <div className="p-3 bg-amber-50/50 border border-amber-200/60 rounded-xl text-center">
                <p className="text-[11px] text-amber-800 font-medium">Sin Hoja de Vida registrada</p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setIsEditingModalOpen(true)}
                    className="mt-1.5 text-[11px] font-bold text-lilac-700 hover:underline cursor-pointer inline-flex items-center gap-1"
                  >
                    <Pencil size={11} /> Subir documento ahora
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Tarjeta Datos Bancarios */}
          <div className="card p-5 bg-white border border-lilac-100 rounded-3xl shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-lilac-50 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                  <Landmark size={15} />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-ink-900">Datos Bancarios</h3>
                  <p className="text-[10px] text-ink-500">Para pago de honorarios y transferencias</p>
                </div>
              </div>
            </div>

            {teacher.bank_name || teacher.bank_account_number ? (
              <div className="space-y-2.5 text-xs">
                {teacher.bank_name && (
                  <div className="flex flex-wrap justify-between items-center gap-2 py-1 border-b border-dashed border-slate-100">
                    <span className="text-ink-400 font-medium">Banco:</span>
                    <span className="font-bold text-ink-900 text-right">{teacher.bank_name}</span>
                  </div>
                )}
                {teacher.bank_account_type && (
                  <div className="flex flex-wrap justify-between items-center gap-2 py-1 border-b border-dashed border-slate-100">
                    <span className="text-ink-400 font-medium">Tipo de Cuenta:</span>
                    <span className="font-medium text-ink-800 text-right">
                      {teacher.bank_account_type === "Ahorros" ? "Cuenta de Ahorros" : teacher.bank_account_type === "Corriente" ? "Cuenta Corriente" : teacher.bank_account_type}
                    </span>
                  </div>
                )}
                {teacher.bank_account_number && (
                  <div className="flex flex-wrap justify-between items-center gap-2 py-1 border-b border-dashed border-slate-100">
                    <span className="text-ink-400 font-medium">Nº de Cuenta:</span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-bold text-ink-900 text-xs bg-slate-100 px-2 py-0.5 rounded break-all">
                        {teacher.bank_account_number}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(teacher.bank_account_number);
                          setCopiedAccount(true);
                          setTimeout(() => setCopiedAccount(false), 2000);
                        }}
                        title="Copiar número de cuenta"
                        className="p-1 hover:bg-slate-100 text-ink-500 hover:text-ink-800 rounded transition cursor-pointer shrink-0"
                      >
                        {copiedAccount ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                )}
                {teacher.bank_account_owner && (
                  <div className="flex flex-wrap justify-between items-center gap-2 py-1 border-b border-dashed border-slate-100">
                    <span className="text-ink-400 font-medium">Titular:</span>
                    <span className="font-semibold text-ink-800 text-right break-words">{teacher.bank_account_owner}</span>
                  </div>
                )}
                {teacher.bank_account_id && (
                  <div className="flex flex-wrap justify-between items-center gap-2 py-1">
                    <span className="text-ink-400 font-medium">CI / RUC Titular:</span>
                    <span className="font-mono font-medium text-ink-800 break-all">{teacher.bank_account_id}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 bg-amber-50/60 border border-amber-200/60 rounded-xl text-center">
                <p className="text-[11px] text-amber-800 font-medium">Sin datos bancarios registrados</p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setIsEditingModalOpen(true)}
                    className="mt-1.5 text-[11px] font-bold text-lilac-700 hover:underline cursor-pointer inline-flex items-center gap-1"
                  >
                    <Pencil size={11} /> Registrar cuenta ahora
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Columna Derecha: Indicadores y Sección de Atenciones/Cursos */}
        <div className="md:col-span-2 space-y-4 min-w-0">
          {/* ── Indicadores Clave: Atenciones, Cursos Asignados, Facturación ── */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 1. Atenciones */}
            <div className="card p-3.5 bg-teal-50/40 border border-teal-100 rounded-2xl flex items-center gap-3 shadow-2xs">
              <div className="w-10 h-10 rounded-xl bg-white border border-teal-200 flex items-center justify-center text-teal-600 shrink-0 shadow-2xs">
                <Stethoscope size={19} />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-ink-500 font-medium truncate">Atenciones</div>
                <div className="text-lg font-bold text-teal-950 leading-tight">
                  {attendedInPeriod}{" "}
                  <span className="text-xs text-ink-400 font-normal">/ {dateFilteredAppointments.length}</span>
                </div>
                <div className="text-[10px] text-teal-700 font-medium">
                  {datePreset === "all" ? "Histórico total" : "En período seleccionado"}
                </div>
              </div>
            </div>

            {/* 2. Cursos Asignados */}
            <div className="card p-3.5 bg-lilac-50/50 border border-lilac-100 rounded-2xl flex items-center gap-3 shadow-2xs">
              <div className="w-10 h-10 rounded-xl bg-white border border-lilac-200 flex items-center justify-center text-lilac-600 shrink-0 shadow-2xs">
                <GraduationCap size={19} />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-ink-500 font-medium truncate">Cursos Asignados</div>
                <div className="text-lg font-bold text-ink-900 leading-tight">
                  {assignedCourses.length}
                </div>
                <div className="text-[10px] text-lilac-700 font-medium">
                  {totalClassesCount === 1 ? "1 clase dictada" : `${totalClassesCount} clases dictadas`}
                </div>
              </div>
            </div>

            {/* 3. Facturación */}
            <div className="card p-3.5 bg-emerald-50/40 border border-emerald-100 rounded-2xl flex items-center gap-3 shadow-2xs">
              <div className="w-10 h-10 rounded-xl bg-white border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0 shadow-2xs">
                <DollarSign size={19} />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-ink-500 font-medium truncate">Facturación Período</div>
                <div className="text-base sm:text-lg font-bold text-emerald-950 leading-tight truncate">
                  {formatCurrency(totalBilledInPeriod)}
                </div>
                <div className="text-[10px] text-emerald-700 font-medium flex items-center gap-1 truncate" title={`Clínica: ${formatCurrency(clinicBilledInPeriod)}${coursesBilledInPeriod > 0 ? ` · Cursos: ${formatCurrency(coursesBilledInPeriod)}` : ""}`}>
                  <span>🏥 {formatCurrency(clinicBilledInPeriod)}</span>
                  {coursesBilledInPeriod > 0 && <span>· 🎓 {formatCurrency(coursesBilledInPeriod)}</span>}
                </div>
              </div>
            </div>
          </div>

          {/* ── Barra de Filtro de Fechas y Exportación ── */}
          <div className="bg-white border border-lilac-100 rounded-2xl p-3 sm:p-3.5 shadow-2xs space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              {/* Presets de fecha */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-ink-600 flex items-center gap-1 mr-1">
                  <Calendar size={13} className="text-lilac-600" />
                  <span>Filtrar por fecha:</span>
                </span>
                <button
                  type="button"
                  onClick={() => applyPreset("last_month")}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                    datePreset === "last_month"
                      ? "bg-lilac-700 text-white shadow-2xs"
                      : "text-ink-600 hover:text-ink-900 bg-lilac-50/60 border border-lilac-100"
                  }`}
                >
                  Último Mes (30 días)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("this_month")}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                    datePreset === "this_month"
                      ? "bg-lilac-700 text-white shadow-2xs"
                      : "text-ink-600 hover:text-ink-900 bg-lilac-50/60 border border-lilac-100"
                  }`}
                >
                  Mes Actual
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("previous_month")}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                    datePreset === "previous_month"
                      ? "bg-lilac-700 text-white shadow-2xs"
                      : "text-ink-600 hover:text-ink-900 bg-lilac-50/60 border border-lilac-100"
                  }`}
                >
                  Mes Anterior
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("all")}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                    datePreset === "all"
                      ? "bg-lilac-700 text-white shadow-2xs"
                      : "text-ink-600 hover:text-ink-900 bg-lilac-50/60 border border-lilac-100"
                  }`}
                >
                  Todo el Histórico
                </button>
              </div>

              {/* Controles de Rango Personalizado y Botón Exportar */}
              <div className="flex items-center gap-2 flex-wrap">
                {datePreset !== "all" && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs bg-slate-50 border border-lilac-100 px-2.5 py-1.5 rounded-xl w-full sm:w-auto">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-ink-400 font-medium">Desde:</span>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          setDatePreset("custom");
                        }}
                        className="text-xs bg-transparent text-ink-800 font-semibold focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-ink-400 font-medium">Hasta:</span>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => {
                          setEndDate(e.target.value);
                          setDatePreset("custom");
                        }}
                        className="text-xs bg-transparent text-ink-800 font-semibold focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-2xs transition-colors cursor-pointer"
                  title="Descargar reporte en formato CSV / Excel compatible con Office"
                >
                  <Download size={13} />
                  <span>Exportar CSV</span>
                </button>
              </div>
            </div>

            {/* Rótulo de rango activo */}
            <div className="text-[11px] text-ink-500 flex items-center justify-between border-t border-lilac-50 pt-1.5 flex-wrap gap-2">
              <div>
                {datePreset === "all" ? (
                  <span>Mostrando <b>todo el historial</b> sin restricción de fechas.</span>
                ) : (
                  <span>
                    Mostrando del <b>{formatDateES(startDate)}</b> al <b>{formatDateES(endDate)}</b>{" "}
                    ({dateFilteredAppointments.length} de {assignedAppointments.length} citas en este período)
                  </span>
                )}
              </div>
              <div className="text-emerald-800 font-extrabold text-xs">
                Facturado: {formatCurrency(totalBilledInPeriod)}
              </div>
            </div>
          </div>

          {/* ── Contenedor de Atenciones y Cursos (Bajo los Indicadores) ── */}
          <div className="bg-white border border-lilac-100 rounded-3xl shadow-sm overflow-hidden">
            {/* Encabezado de Pestañas Integrado */}
            <div className="flex border-b border-lilac-100 bg-lilac-50/20 px-3 sm:px-6 pt-3 gap-1.5 sm:gap-2 flex-wrap">
              {/* Pestaña: Atenciones a Pacientes */}
              <button
                type="button"
                onClick={() => setActiveTab("atenciones")}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 sm:py-3 font-bold text-xs rounded-t-2xl transition cursor-pointer ${
                  activeTab === "atenciones"
                    ? "bg-white text-teal-800 border-t-2 border-l border-r border-teal-300 shadow-2xs -mb-px"
                    : "text-ink-600 hover:text-ink-900 hover:bg-white/60"
                }`}
              >
                <Stethoscope size={15} className={activeTab === "atenciones" ? "text-teal-600" : "text-ink-400"} />
                <span>Atenciones a Pacientes ({dateFilteredAppointments.length})</span>
              </button>

              {/* Pestaña: Cursos Asignados */}
              <button
                type="button"
                onClick={() => setActiveTab("cursos")}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 sm:py-3 font-bold text-xs rounded-t-2xl transition cursor-pointer ${
                  activeTab === "cursos"
                    ? "bg-white text-lilac-800 border-t-2 border-l border-r border-lilac-300 shadow-2xs -mb-px"
                    : "text-ink-600 hover:text-ink-900 hover:bg-white/60"
                }`}
              >
                <GraduationCap size={15} className={activeTab === "cursos" ? "text-lilac-600" : "text-ink-400"} />
                <span>Cursos Asignados ({assignedCourses.length})</span>
              </button>

              {/* Pestaña: Clases Dictadas */}
              <button
                type="button"
                onClick={() => setActiveTab("clases")}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 sm:py-3 font-bold text-xs rounded-t-2xl transition cursor-pointer ${
                  activeTab === "clases"
                    ? "bg-white text-blue-800 border-t-2 border-l border-r border-blue-300 shadow-2xs -mb-px"
                    : "text-ink-600 hover:text-ink-900 hover:bg-white/60"
                }`}
              >
                <Calendar size={15} className={activeTab === "clases" ? "text-blue-600" : "text-ink-400"} />
                <span>Clases Dictadas ({totalClassesCount})</span>
              </button>
            </div>

        {/* Contenido de la Pestaña Activa */}
        <div className="p-3 sm:p-6">
          {/* TAB 1: ATENCIONES A PACIENTES */}
          {activeTab === "atenciones" && (
            <div className="space-y-4">
              {/* Filtros internos de citas */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-lilac-50/20 p-3 rounded-2xl border border-lilac-100">
                {/* Status Pills */}
                <div className="flex items-center gap-1 flex-wrap">
                  {[
                    { id: "all", label: `Todas (${dateFilteredAppointments.length})` },
                    { id: "attended", label: `Atendidas (${attendedInPeriod})` },
                    { id: "scheduled", label: `Agendadas (${dateFilteredAppointments.filter(a => a.status === "scheduled").length})` },
                    { id: "no_show", label: `No asistió (${dateFilteredAppointments.filter(a => a.status === "no_show").length})` },
                    { id: "cancelled", label: `Canceladas (${dateFilteredAppointments.filter(a => a.status === "cancelled").length})` },
                  ].map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => setApptStatusFilter(filter.id)}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                        apptStatusFilter === filter.id
                          ? "bg-teal-600 text-white shadow-2xs"
                          : "text-ink-600 hover:text-ink-900 hover:bg-white"
                      }`}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>

                {/* Search */}
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={14} />
                  <input
                    type="text"
                    placeholder="Buscar por paciente, motivo..."
                    value={apptSearch}
                    onChange={(e) => setApptSearch(e.target.value)}
                    className="w-full text-xs pl-8 pr-3 py-1.5 bg-white border border-lilac-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {/* Lista o Tabla de Citas */}
              {filteredAppointments.length === 0 ? (
                <div className="p-8 text-center text-sm text-ink-500 italic bg-teal-50/20 border border-teal-100/60 rounded-2xl">
                  {assignedAppointments.length === 0
                    ? "Este especialista no tiene citas ni atenciones a pacientes asignadas."
                    : "No se encontraron citas en el período seleccionado o con los filtros aplicados."}
                </div>
              ) : (
                <div className="border border-lilac-100 rounded-2xl overflow-hidden shadow-2xs">
                  {/* Vista móvil en tarjetas (sin recortes ni scroll horizontal) */}
                  <div className="md:hidden divide-y divide-lilac-100">
                    {filteredAppointments.map((appt) => {
                      const p = Array.isArray(appt.patient) ? appt.patient[0] : appt.patient;
                      const hasFicha = Array.isArray(appt.dental_consultation)
                        ? appt.dental_consultation.length > 0
                        : !!appt.dental_consultation;

                      return (
                        <div key={appt.id} className="p-3.5 space-y-2.5 bg-white">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-900">
                              <Clock size={13} className="text-teal-600 shrink-0" />
                              <span>{formatDateTimeES(appt.starts_at)}</span>
                            </div>
                            <div className="shrink-0">{renderApptStatusBadge(appt.status)}</div>
                          </div>

                          <div className="space-y-0.5">
                            <div className="text-sm font-bold text-ink-950 leading-snug">
                              {p?.full_name || "Paciente no especificado"}
                            </div>
                            {(p?.phone || p?.document_number) && (
                              <div className="text-[11px] text-ink-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                {p?.phone && <span>{p.phone}</span>}
                                {p?.document_number && <span>• C.I. {p.document_number}</span>}
                              </div>
                            )}
                            <div className="text-xs text-ink-700 pt-0.5">
                              {appt.reason || <span className="text-ink-400 italic">Sin motivo especificado</span>}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 bg-emerald-50/40 border border-emerald-100 rounded-xl px-3 py-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                              Facturación SRI
                            </span>
                            <div>{renderApptBilling(appt, "right")}</div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div>{renderApptFicha(appt, hasFicha)}</div>
                            <Link
                              href={`/erp/citas/${appt.id}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-lilac-700 hover:text-lilac-900 bg-lilac-50 hover:bg-lilac-100 border border-lilac-200 px-2.5 py-1 rounded-xl transition"
                            >
                              <span>Ver Cita</span>
                              <ExternalLink size={11} />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Vista escritorio en tabla */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-lilac-50/60 text-[10px] font-bold text-ink-500 uppercase tracking-wider border-b border-lilac-100">
                        <tr>
                          <th className="text-left px-3.5 py-3">Fecha y Hora</th>
                          <th className="text-left px-3.5 py-3">Paciente</th>
                          <th className="text-left px-3.5 py-3">Motivo de Consulta</th>
                          <th className="text-right px-3.5 py-3 text-emerald-800">Facturación SRI</th>
                          <th className="text-center px-3.5 py-3">Estado</th>
                          <th className="text-center px-3.5 py-3">Ficha Clínica</th>
                          <th className="text-right px-3.5 py-3">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-lilac-50">
                        {filteredAppointments.map((appt) => {
                          const p = Array.isArray(appt.patient) ? appt.patient[0] : appt.patient;
                          const hasFicha = Array.isArray(appt.dental_consultation)
                            ? appt.dental_consultation.length > 0
                            : !!appt.dental_consultation;

                          return (
                            <tr key={appt.id} className="hover:bg-teal-50/20 transition-colors">
                              <td className="px-3.5 py-3 font-semibold text-ink-900 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <Clock size={13} className="text-teal-600" />
                                  <span>{formatDateTimeES(appt.starts_at)}</span>
                                </div>
                              </td>

                              <td className="px-3.5 py-3">
                                <div className="font-bold text-ink-950">
                                  {p?.full_name || "Paciente no especificado"}
                                </div>
                                <div className="text-[11px] text-ink-500 flex items-center gap-2">
                                  {p?.phone && <span>{p.phone}</span>}
                                  {p?.document_number && <span>• C.I. {p.document_number}</span>}
                                </div>
                              </td>

                              <td className="px-3.5 py-3 text-ink-700 max-w-xs truncate">
                                {appt.reason || <span className="text-ink-400 italic">Sin motivo especificado</span>}
                              </td>

                              {/* Facturación en posición destacada */}
                              <td className="px-3.5 py-3 text-right whitespace-nowrap">
                                {renderApptBilling(appt, "right")}
                              </td>

                              <td className="px-3.5 py-3 text-center whitespace-nowrap">
                                {renderApptStatusBadge(appt.status)}
                              </td>

                              <td className="px-3.5 py-3 text-center">
                                {renderApptFicha(appt, hasFicha)}
                              </td>

                              <td className="px-3.5 py-3 text-right">
                                <Link
                                  href={`/erp/citas/${appt.id}`}
                                  className="inline-flex items-center gap-1 text-xs font-bold text-lilac-700 hover:text-lilac-900 bg-lilac-50 hover:bg-lilac-100 border border-lilac-200 px-2.5 py-1 rounded-xl transition"
                                >
                                  <span>Ver Cita</span>
                                  <ExternalLink size={11} />
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CURSOS ASIGNADOS CON FACTURACIÓN */}
          {activeTab === "cursos" && isTeacher && (
            <div className="space-y-4">
              {assignedCourses.length === 0 ? (
                <div className="p-8 text-center text-sm text-ink-500 italic bg-lilac-50/20 border border-lilac-100/60 rounded-2xl">
                  Este docente no está asignado a ningún curso actualmente.
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {(dateFilteredCourses || assignedCourses).map((c: any) => {
                    const billedAmount = Number(c.periodBilled ?? c.billed_total ?? 0);
                    const invoicesCount = Number(c.periodInvoicesCount ?? c.invoices_count ?? 0);

                    return (
                      <div key={c.id} className="p-4 bg-white border border-lilac-100 rounded-2xl shadow-2xs flex flex-col justify-between space-y-3">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-lilac-700 bg-lilac-50 border border-lilac-100 px-2 py-0.5 rounded-md">
                              {c.role === "principal" ? "Docente Principal" : c.role || "Docente"}
                            </span>
                            <span className="text-[11px] text-ink-400 font-medium">
                              {c.cursos?.status === "active" ? "🟢 Abierto" : c.cursos?.status === "in_progress" ? "🔵 En Ejecución" : "⚪ Finalizado"}
                            </span>
                          </div>
                          <h3 className="font-bold text-ink-950 text-sm mt-2">{c.cursos?.name}</h3>
                          <p className="text-xs text-ink-500 mt-1 line-clamp-2">{c.cursos?.description || "Sin descripción"}</p>
                        </div>

                        {/* Indicador de Facturación del Curso */}
                        <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-3 flex items-center justify-between">
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Facturación del Curso</div>
                            <div className="text-lg font-black text-emerald-900 leading-tight mt-0.5">
                              {formatCurrency(billedAmount)}
                            </div>
                            <div className="text-[10px] text-emerald-700 font-medium">
                              {invoicesCount === 1 ? "1 factura emitida" : `${invoicesCount} facturas emitidas`}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Alumnos</div>
                            <div className="text-sm font-bold text-ink-900 mt-0.5">
                              {c.student_count || 0} matriculados
                            </div>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-lilac-50 flex items-center justify-between">
                          <span className="text-[11px] text-ink-400 font-mono">
                            {c.cursos?.start_date && formatDateES(c.cursos.start_date)}
                          </span>
                          <Link href={`/erp/cursos/${c.course_id || c.cursos?.id}`} className="text-xs font-bold text-lilac-600 hover:text-lilac-800 flex items-center gap-1">
                            <span>Ver Curso</span>
                            <ExternalLink size={12} />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CLASES DICTADAS */}
          {activeTab === "clases" && isTeacher && (
            <div className="space-y-4">
              {assignedClasses.length === 0 ? (
                <div className="p-8 text-center text-sm text-ink-500 italic bg-blue-50/20 border border-blue-100/60 rounded-2xl">
                  No hay clases programadas registradas para este docente.
                </div>
              ) : (
                <div className="border border-lilac-100 rounded-2xl overflow-hidden divide-y divide-lilac-50">
                  {assignedClasses.map((cls: any) => (
                    <div key={cls.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-lilac-50/10 transition-colors">
                      <div className="space-y-1">
                        <div className="text-xs font-bold text-ink-950 flex items-center gap-2">
                          <span>{cls.title || "Clase Programada"}</span>
                          <span className="text-[10px] font-semibold text-ink-500 bg-lilac-50 px-2 py-0.2 rounded-md">
                            Módulo: {cls.curso_modulos?.name || "General"}
                          </span>
                        </div>
                        <div className="text-[11px] text-ink-500 flex items-center gap-3">
                          <span className="flex items-center gap-1">
                            <Calendar size={12} className="text-lilac-600" />
                            {formatDateES(cls.date)} ({cls.start_time} - {cls.end_time})
                          </span>
                        </div>
                      </div>

                      <Link
                        href={`/erp/cursos/clases?tab=clases&course_id=${cls.curso_modulos?.course_id}&module_id=${cls.module_id}&class_id=${cls.id}`}
                        className="btn-secondary text-xs py-1 px-3 flex items-center gap-1 font-semibold"
                      >
                        <span>Ir a la Clase</span>
                        <ExternalLink size={12} />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  </div>

      {/* MODAL POPUP PARA EDITAR ESPECIALISTA */}
      {isEditingModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full border border-lilac-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header Modal */}
            <div className="px-6 py-4 border-b border-lilac-100 flex items-center justify-between bg-lilac-50/50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-lilac-100 text-lilac-700 flex items-center justify-center font-bold">
                  <Pencil size={16} />
                </div>
                <h3 className="font-bold text-ink-950 text-base">Editar Perfil del Especialista</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditingModalOpen(false);
                  setPreviewPhotoUrl(null);
                  setModalError(null);
                }}
                className="text-ink-400 hover:text-ink-700 p-1.5 rounded-lg transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form Content */}
            <form onSubmit={handleUpdateSubmit} className="p-6 overflow-y-auto space-y-4 flex-1">
              <input type="hidden" name="id" value={teacher.id} />
              <input type="hidden" name="existingPhotoUrl" value={teacher.photo_url || ""} />
              <input type="hidden" name="existingCvUrl" value={teacher.cv_url || ""} />

              {modalError && (
                <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Roles / Checks de Especialista */}
              <div>
                <label className="block text-xs font-semibold text-ink-700 mb-1.5">
                  Roles y Áreas de Participación *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border transition-all cursor-pointer select-none ${
                      editIsDoctor
                        ? "border-teal-400 bg-teal-50/50 text-teal-950 shadow-2xs"
                        : "border-lilac-100 bg-white hover:bg-lilac-50/30 text-ink-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      name="is_doctor"
                      checked={editIsDoctor}
                      onChange={(e) => setEditIsDoctor(e.target.checked)}
                      className="mt-0.5 rounded text-teal-600 focus:ring-teal-500 h-4 w-4 cursor-pointer"
                    />
                    <div className="text-xs">
                      <div className="font-bold flex items-center gap-1">
                        <Stethoscope size={13} className="text-teal-600 shrink-0" />
                        <span>Atención a Pacientes</span>
                      </div>
                      <p className="text-[11px] text-ink-500 mt-0.5 leading-tight">
                        Habilitado para atender consultas y citas en clínica.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border transition-all cursor-pointer select-none ${
                      editIsTeacher
                        ? "border-lilac-400 bg-lilac-50/50 text-lilac-950 shadow-2xs"
                        : "border-lilac-100 bg-white hover:bg-lilac-50/30 text-ink-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      name="is_teacher"
                      checked={editIsTeacher}
                      onChange={(e) => setEditIsTeacher(e.target.checked)}
                      className="mt-0.5 rounded text-lilac-600 focus:ring-lilac-500 h-4 w-4 cursor-pointer"
                    />
                    <div className="text-xs">
                      <div className="font-bold flex items-center gap-1">
                        <GraduationCap size={13} className="text-lilac-600 shrink-0" />
                        <span>Profesor / Cursos</span>
                      </div>
                      <p className="text-[11px] text-ink-500 mt-0.5 leading-tight">
                        Habilitado para impartir cursos y clases académicas.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {/* Avatar Interactivo de Edición de Foto */}
              <div className="flex flex-col items-center justify-center py-2 space-y-1.5">
                <div className="relative group">
                  <div className="w-24 h-24 rounded-2xl overflow-hidden border-2 border-lilac-200 shadow-md bg-lilac-50 flex items-center justify-center">
                    {previewPhotoUrl || teacher.photo_url ? (
                      <img
                        src={previewPhotoUrl || proxyStorageUrl(teacher.photo_url)}
                        alt={teacher.full_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-lilac-100 flex items-center justify-center text-lilac-600 font-bold text-2xl">
                        {teacher.full_name?.charAt(0).toUpperCase() || <UserCheck size={36} />}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute -bottom-1 -right-1 w-8 h-8 rounded-xl bg-lilac-600 hover:bg-lilac-700 text-white flex items-center justify-center shadow-md border-2 border-white transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                    title="Cambiar foto de perfil"
                  >
                    <Pencil size={14} />
                  </button>
                </div>
                <p className="text-[11px] text-ink-500 font-medium">Haz clic en el lápiz para seleccionar una nueva foto</p>
                <input
                  ref={fileInputRef}
                  name="photoFile"
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="hidden"
                />
              </div>

              {/* ── 1. Datos Personales y Profesionales ── */}
              <div>
                <label className="block text-xs font-semibold text-ink-700 mb-1">Nombre completo *</label>
                <input name="fullName" defaultValue={teacher.full_name} required className="input text-xs font-medium" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-700 mb-1">Cédula o RUC *</label>
                  <input
                    name="documentNumber"
                    required
                    maxLength={13}
                    value={editDocNumber}
                    onChange={(e) => setEditDocNumber(e.target.value.replace(/\s+/g, ""))}
                    placeholder="Ej: 1712345678"
                    className="input text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-700 mb-1">Especialidad *</label>
                  <input
                    name="specialty"
                    required
                    defaultValue={teacher.specialty || ""}
                    placeholder="Ej: Implantología, Ortodoncia"
                    className="input text-xs font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-700 mb-1">Teléfono / Celular</label>
                  <input name="phone" defaultValue={teacher.phone || ""} placeholder="Ej: 0998765432" className="input text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-700 mb-1">Correo electrónico</label>
                  <input name="email" type="email" defaultValue={teacher.email || ""} placeholder="Ej: especialista@facop.com" className="input text-xs" />
                </div>
              </div>

              {/* ── 2. Hoja de Vida / CV (Inmediatamente después de datos personales) ── */}
              <div className="p-3 bg-lilac-50/30 border border-lilac-100 rounded-2xl space-y-2">
                <label className="block text-xs font-bold text-ink-800 flex items-center gap-1.5">
                  <FileText size={14} className="text-lilac-600" />
                  <span>Hoja de Vida / CV (PDF o Documento)</span>
                </label>
                {teacher.cv_url && (
                  <div className="p-2 bg-white rounded-xl border border-lilac-100 flex items-center justify-between">
                    <a
                      href={proxyStorageUrl(teacher.cv_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-lilac-700 font-semibold hover:underline inline-flex items-center gap-1.5"
                    >
                      <FileText size={13} /> Ver CV actual adjunto
                    </a>
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-md">
                      Cargado
                    </span>
                  </div>
                )}
                <input
                  name="cvFile"
                  type="file"
                  accept=".pdf,.doc,.docx,application/pdf"
                  className="w-full text-xs text-ink-600 file:mr-3 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-lilac-50 file:text-lilac-700 hover:file:bg-lilac-100 bg-white border border-lilac-200 rounded-xl p-1 focus:outline-none cursor-pointer"
                />
                <p className="text-[10px] text-ink-400">Selecciona un nuevo archivo si deseas reemplazar la hoja de vida</p>
              </div>

              {/* ── 3. Datos Bancarios (Al final y Colapsable) ── */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-2xs">
                <button
                  type="button"
                  onClick={() => setEditBankOpen(!editBankOpen)}
                  className="w-full px-3.5 py-2.5 bg-slate-50/90 hover:bg-slate-100/80 transition flex items-center justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Landmark size={15} className="text-emerald-700 shrink-0" />
                    <span>Datos Bancarios (Para Transferencias / Honorarios)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-500 text-xs font-semibold">
                    <span className="text-[10px] font-mono text-slate-400">
                      {teacher.bank_account_number ? "Configurado" : "Opcional"}
                    </span>
                    {editBankOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </div>
                </button>

                {editBankOpen && (
                  <div className="p-3.5 bg-slate-50/40 border-t border-slate-200 space-y-3 animate-in fade-in duration-150">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Banco o Entidad Financiera
                        </label>
                        <input
                          name="bankName"
                          defaultValue={teacher.bank_name || ""}
                          list="bancos-especialista-edit-list"
                          placeholder="Ej: Banco Pichincha"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-lilac-500"
                        />
                        <datalist id="bancos-especialista-edit-list">
                          <option value="Banco Pichincha" />
                          <option value="Banco Guayaquil" />
                          <option value="Produbanco" />
                          <option value="Banco del Pacífico" />
                          <option value="Banco Internacional" />
                          <option value="Banco Bolivariano" />
                          <option value="Banco Solidario" />
                          <option value="Banco General Rumiñahui" />
                          <option value="Banco del Austro" />
                          <option value="Cooperativa JEP" />
                          <option value="Cooperativa Policía Nacional" />
                          <option value="Cooperativa Alianza del Valle" />
                          <option value="Mutualista Pichincha" />
                          <option value="Cooperativa 29 de Octubre" />
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Tipo de Cuenta
                        </label>
                        <select
                          name="bankAccountType"
                          defaultValue={teacher.bank_account_type || ""}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-lilac-500"
                        >
                          <option value="">- Seleccionar tipo -</option>
                          <option value="Ahorros">Cuenta de Ahorros</option>
                          <option value="Corriente">Cuenta Corriente</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Número de Cuenta
                      </label>
                      <input
                        name="bankAccountNumber"
                        defaultValue={teacher.bank_account_number || ""}
                        placeholder="Ej: 2200123456"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-lilac-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Titular de la Cuenta
                        </label>
                        <input
                          name="bankAccountOwner"
                          defaultValue={teacher.bank_account_owner || ""}
                          placeholder="Nombre del beneficiario"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-lilac-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Cédula / RUC del Titular
                        </label>
                        <input
                          name="bankAccountId"
                          value={editBankId}
                          onChange={(e) => setEditBankId(e.target.value.replace(/\s+/g, ""))}
                          placeholder="Cédula / RUC titular"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-lilac-500"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-lilac-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingModalOpen(false);
                    setPreviewPhotoUrl(null);
                    setModalError(null);
                  }}
                  className="btn-secondary text-xs px-4 py-2 cursor-pointer"
                  disabled={loading}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary text-xs px-5 py-2 shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  {loading ? "Guardando..." : "Guardar Cambios"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
