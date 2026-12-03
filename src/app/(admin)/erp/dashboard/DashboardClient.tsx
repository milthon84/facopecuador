"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  Printer,
  CalendarDays,
  FileSpreadsheet,
  Award,
  GraduationCap,
  BookOpen,
  ArrowUpRight,
  Stethoscope,
  DollarSign,
  Wallet,
  Users,
  Building2,
  Coins,
  ArrowDownRight,
  PieChart,
  Presentation,
  ChevronDown,
  ChevronUp,
  Download,
  Receipt,
  Search,
  Clock,
  FileText,
} from "lucide-react";
import { formatTimeLocal } from "@/lib/availability";
import { resolveExpenseArea, EXPENSE_AREA_CONFIG, ExpenseArea } from "@/lib/expense-areas";

export interface AppointmentData {
  id: string;
  starts_at: string;
  ends_at: string;
  status: "scheduled" | "attended" | "no_show" | "cancelled";
  reason: string | null;
  patient_id: string;
  doctor_id: string | null;
  patient: {
    id: string;
    full_name: string;
    document_number: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  doctor: {
    id: string;
    full_name: string;
    specialty: string | null;
    photo_url: string | null;
  } | null;
  dental_consultation: {
    id: string;
    treatment_notes?: string;
    created_at?: string;
  } | null;
  invoice?: {
    id: string;
    total: number;
    invoice_number: string;
    sri_status: string;
  } | null;
  billed_amount?: number;
}

export interface DoctorOption {
  id: string;
  full_name: string;
  specialty?: string | null;
  photo_url?: string | null;
}

export interface CourseSummaryData {
  id: string;
  name: string;
  status: string;
  start_date: string;
  end_date: string;
  max_students?: number | null;
  total_cost?: number;
  enrolled_count: number;
  modules_count: number;
  billed_amount: number;
  formatted_billed: string;
  invoices_count: number;
}

export interface DoctorExpenseData {
  id: string;
  expense_date: string;
  total: number;
  supplier_name: string | null;
  supplier_ruc?: string | null;
  description: string | null;
  category: string | null;
  area?: string | null;
  notes?: string | null;
  resolvedArea?: ExpenseArea;
}

export interface OtherInvoiceData {
  id: string;
  invoice_number: string;
  total: number;
  created_at: string;
  description?: string;
}

export interface CoworkingRentalData {
  id: string;
  rental_date: string;
  start_time: string;
  end_time: string;
  hours: number;
  status: "reservado" | "en_curso" | "finalizado" | "facturado" | "cancelado";
  resource_type: string;
  resource_identifier?: string | null;
  doctor_name: string;
  doctor_document?: string | null;
  doctor_phone?: string | null;
  doctor_email?: string | null;
  total_price: number;
  invoice_id?: string | null;
  invoice_number?: string | null;
  created_at?: string;
  invoice?: {
    id: string;
    total: number;
    invoice_number: string;
    sri_status: string;
  } | null;
}

type PeriodType = "day" | "week" | "month" | "year" | "custom";

interface Props {
  initialAppointments: AppointmentData[];
  doctors: DoctorOption[];
  courses?: CourseSummaryData[];
  expenses?: DoctorExpenseData[];
  otherInvoices?: OtherInvoiceData[];
  coworkingRentals?: CoworkingRentalData[];
  loadedYear?: number | "all";
  initialPeriod?: PeriodType;
  initialDay?: string;
  initialMonth?: string;
  initialYear?: number;
}

const COURSE_STATUS_CONFIG: Record<string, { label: string; cls: string }> = {
  draft:       { label: "Borrador", cls: "bg-gray-100 text-gray-700 border-gray-200" },
  active:      { label: "Abierto", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  in_progress: { label: "En Curso", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  completed:   { label: "Finalizado", cls: "bg-lilac-50 text-lilac-700 border-lilac-200" },
  cancelled:   { label: "Cancelado", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const formatDateShort = (d: string) => {
  if (!d) return "—";
  try {
    const parts = d.split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0].slice(2)}`;
    }
    return new Date(d + "T12:00:00").toLocaleDateString("es-EC", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    });
  } catch {
    return d;
  }
};

export default function DashboardClient({
  initialAppointments,
  doctors,
  courses = [],
  expenses = [],
  otherInvoices = [],
  coworkingRentals = [],
  loadedYear = "all",
  initialPeriod = "month",
  initialDay,
  initialMonth,
  initialYear,
}: Props) {
  const router = useRouter();
  // Period Mode
  const [period, setPeriod] = useState<PeriodType>(initialPeriod);
  const [coworkingViewMode, setCoworkingViewMode] = useState<"spaces" | "rentals">("spaces");
  const [clinicViewMode, setClinicViewMode] = useState<"doctors" | "breakdown">("doctors");
  const [expandedDoctorId, setExpandedDoctorId] = useState<string | null>(null);
  const [breakdownDoctorFilter, setBreakdownDoctorFilter] = useState<string>("all");
  const [breakdownSearch, setBreakdownSearch] = useState<string>("");

  // Date anchors (Ecuador UTC-5 base)
  const todayStr = useMemo(() => {
    return new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
  }, []);

  const [selectedDay, setSelectedDay] = useState<string>(initialDay || todayStr);
  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth || todayStr.slice(0, 7)); // YYYY-MM
  const [selectedYear, setSelectedYear] = useState<number>(initialYear || new Date().getFullYear());

  // Custom range
  const [customStart, setCustomStart] = useState<string>(todayStr);
  const [customEnd, setCustomEnd] = useState<string>(todayStr);

  // Si el usuario selecciona una fecha o rango fuera de la ventana cargada, recargar datos del servidor para ese año (o todo)
  useEffect(() => {
    if (loadedYear === "all") return;
    let targetYear = selectedYear;
    if (period === "day" || period === "week") {
      targetYear = Number(selectedDay.slice(0, 4));
    } else if (period === "month") {
      targetYear = Number(selectedMonth.slice(0, 4));
    } else if (period === "custom") {
      const sy = Number(customStart.slice(0, 4));
      const ey = Number(customEnd.slice(0, 4));
      if (sy !== ey || sy !== loadedYear) {
        const params = new URLSearchParams();
        params.set("year", "all");
        params.set("period", "custom");
        router.replace(`/erp/dashboard?${params.toString()}`);
        return;
      }
      targetYear = sy;
    }

    if (targetYear && targetYear !== loadedYear) {
      const params = new URLSearchParams();
      params.set("year", String(targetYear));
      params.set("period", period);
      if (period === "day" || period === "week") params.set("day", selectedDay);
      if (period === "month") params.set("month", selectedMonth);
      router.replace(`/erp/dashboard?${params.toString()}`);
    }
  }, [loadedYear, period, selectedDay, selectedMonth, selectedYear, customStart, customEnd, router]);

  // Helper date calculations
  const { dateRange, periodLabel } = useMemo(() => {
    if (period === "day") {
      const [y, m, d] = selectedDay.split("-").map(Number);
      const start = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
      const end = new Date(Date.UTC(y, m - 1, d + 1, 4, 59, 59));
      const label = new Date(selectedDay + "T12:00:00-05:00").toLocaleDateString("es-EC", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric"
      });
      return { dateRange: { start, end }, periodLabel: label };
    }

    if (period === "week") {
      const [y, m, d] = selectedDay.split("-").map(Number);
      const cur = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      const dayOfWeek = cur.getUTCDay(); // 0 is Sun, 1 is Mon
      const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

      const mon = new Date(cur);
      mon.setUTCDate(cur.getUTCDate() + diffToMon);

      const sun = new Date(mon);
      sun.setUTCDate(mon.getUTCDate() + 6);

      const start = new Date(Date.UTC(mon.getUTCFullYear(), mon.getUTCMonth(), mon.getUTCDate(), 5, 0, 0));
      const end = new Date(Date.UTC(sun.getUTCFullYear(), sun.getUTCMonth(), sun.getUTCDate() + 1, 4, 59, 59));

      const label = `${mon.getUTCDate()} ${mon.toLocaleDateString("es-EC", { month: "short" })} - ${sun.getUTCDate()} ${sun.toLocaleDateString("es-EC", { month: "short", year: "numeric" })}`;
      return { dateRange: { start, end }, periodLabel: label };
    }

    if (period === "month") {
      const [y, m] = selectedMonth.split("-").map(Number);
      const start = new Date(Date.UTC(y, m - 1, 1, 5, 0, 0));
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const end = new Date(Date.UTC(y, m - 1, lastDay + 1, 4, 59, 59));
      const label = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0)).toLocaleDateString("es-EC", {
        month: "long",
        year: "numeric",
      });
      return { dateRange: { start, end }, periodLabel: label };
    }

    if (period === "year") {
      const start = new Date(Date.UTC(selectedYear, 0, 1, 5, 0, 0));
      const end = new Date(Date.UTC(selectedYear, 11, 31 + 1, 4, 59, 59));
      return { dateRange: { start, end }, periodLabel: `Año ${selectedYear}` };
    }

    // Custom
    const [sy, sm, sd] = customStart.split("-").map(Number);
    const [ey, em, ed] = customEnd.split("-").map(Number);
    const start = new Date(Date.UTC(sy, sm - 1, sd, 5, 0, 0));
    const end = new Date(Date.UTC(ey, em - 1, ed + 1, 4, 59, 59));
    const label = `${customStart} al ${customEnd}`;
    return { dateRange: { start, end }, periodLabel: label };
  }, [period, selectedDay, selectedMonth, selectedYear, customStart, customEnd]);

  // Filter Appointments by Selected Range
  const periodAppointments = useMemo(() => {
    return initialAppointments.filter((a) => {
      const apptDate = new Date(a.starts_at);
      return apptDate >= dateRange.start && apptDate <= dateRange.end;
    });
  }, [initialAppointments, dateRange]);

  // Filter Expenses by Selected Range
  const periodExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (!e.expense_date) return false;
      const expDate = new Date(e.expense_date + "T12:00:00-05:00");
      return expDate >= dateRange.start && expDate <= dateRange.end;
    });
  }, [expenses, dateRange]);

  // Filter Other Invoices (facturación no vinculada a citas ni a cursos) by Selected Range
  const periodOtherInvoices = useMemo(() => {
    return (otherInvoices || []).filter((inv) => {
      if (!inv.created_at) return false;
      const invDate = new Date(inv.created_at);
      return invDate >= dateRange.start && invDate <= dateRange.end;
    });
  }, [otherInvoices, dateRange]);

  const otherBilled = useMemo(() => {
    return periodOtherInvoices.reduce((acc, inv) => acc + (Number(inv.total) || 0), 0);
  }, [periodOtherInvoices]);

  // Filter Coworking Rentals by Selected Range
  const periodRentals = useMemo(() => {
    return (coworkingRentals || []).filter((r) => {
      if (!r.rental_date) return false;
      const rDate = new Date(r.rental_date + "T12:00:00-05:00");
      return rDate >= dateRange.start && rDate <= dateRange.end;
    });
  }, [coworkingRentals, dateRange]);

  // Aggregate Metrics for Clinic
  const stats = useMemo(() => {
    const total = periodAppointments.length;
    const attended = periodAppointments.filter((a) => a.status === "attended").length;
    const scheduled = periodAppointments.filter((a) => a.status === "scheduled").length;

    const completedConsultations = periodAppointments.filter((a) => {
      return a.status === "attended" && a.dental_consultation;
    }).length;

    let totalBilled = 0;
    let billedInvoicesCount = 0;

    periodAppointments.forEach((a) => {
      const b = Number(a.billed_amount || a.invoice?.total || 0);
      if (b > 0) {
        totalBilled += b;
        billedInvoicesCount++;
      }
    });

    const pendingInvoices = periodAppointments.filter((a) => {
      const b = Number(a.billed_amount || a.invoice?.total || 0);
      return a.status === "attended" && (!a.invoice || b <= 0);
    }).length;

    const formattedTotalBilled = new Intl.NumberFormat("es-EC", {
      style: "currency",
      currency: "USD",
    }).format(totalBilled);

    return {
      total,
      attended,
      scheduled,
      completedConsultations,
      pendingInvoices,
      totalBilled,
      billedInvoicesCount,
      formattedTotalBilled,
    };
  }, [periodAppointments]);

  // Doctor Breakdown Stats & Doctor Expenses
  const doctorStats = useMemo(() => {
    const map = new Map<string, {
      doctor: DoctorOption;
      total: number;
      attended: number;
      pendingInvoices: number;
      billedTotal: number;
      formattedBilled: string;
      expensesPaid: number;
      formattedExpensesPaid: string;
      netTotal: number;
      formattedNetTotal: string;
      expensesCount: number;
    }>();

    let unassignedTotal = 0;
    let unassignedAttended = 0;
    let unassignedPendingInvoices = 0;
    let unassignedBilled = 0;

    // Inicializar doctores
    periodAppointments.forEach((a) => {
      const billed = Number(a.billed_amount || a.invoice?.total || 0);
      const isPending = a.status === "attended" && (!a.invoice || billed <= 0);

      if (!a.doctor_id) {
        unassignedTotal++;
        if (a.status === "attended") unassignedAttended++;
        if (isPending) unassignedPendingInvoices++;
        unassignedBilled += billed;
        return;
      }

      const docObj = a.doctor || doctors.find((d) => d.id === a.doctor_id) || {
        id: a.doctor_id,
        full_name: "Doctor Desconocido",
        specialty: "",
        photo_url: null,
      };

      const curr = map.get(a.doctor_id) || {
        doctor: docObj,
        total: 0,
        attended: 0,
        pendingInvoices: 0,
        billedTotal: 0,
        formattedBilled: "$0.00",
        expensesPaid: 0,
        formattedExpensesPaid: "$0.00",
        netTotal: 0,
        formattedNetTotal: "$0.00",
        expensesCount: 0,
      };

      curr.total++;
      if (a.status === "attended") curr.attended++;
      if (isPending) curr.pendingInvoices++;
      curr.billedTotal += billed;

      map.set(a.doctor_id, curr);
    });

    // Mapear gastos asignados a cada doctor
    periodExpenses.forEach((exp) => {
      const sName = (exp.supplier_name || "").toLowerCase().trim();
      const desc = (exp.description || "").toLowerCase().trim();
      const expAmount = Number(exp.total || 0);

      for (const doc of doctors) {
        const docName = (doc.full_name || "").toLowerCase().trim();
        const parts = docName.split(" ").filter((p) => p.length > 2);

        let matches = false;
        if (sName && docName && sName.includes(docName)) matches = true;
        else if (desc && docName && desc.includes(docName)) matches = true;
        else if (parts.length >= 2) {
          if (sName.includes(parts[0]) && sName.includes(parts[parts.length - 1])) matches = true;
          else if (desc.includes(parts[0]) && desc.includes(parts[parts.length - 1])) matches = true;
        }

        if (matches) {
          let curr = map.get(doc.id);
          if (!curr) {
            curr = {
              doctor: doc,
              total: 0,
              attended: 0,
              pendingInvoices: 0,
              billedTotal: 0,
              formattedBilled: "$0.00",
              expensesPaid: 0,
              formattedExpensesPaid: "$0.00",
              netTotal: 0,
              formattedNetTotal: "$0.00",
              expensesCount: 0,
            };
            map.set(doc.id, curr);
          }
          curr.expensesPaid += expAmount;
          curr.expensesCount++;
          break;
        }
      }
    });

    const list = Array.from(map.values()).map((item) => {
      const net = item.billedTotal - item.expensesPaid;
      return {
        ...item,
        netTotal: net,
        formattedBilled: new Intl.NumberFormat("es-EC", {
          style: "currency",
          currency: "USD",
        }).format(item.billedTotal),
        formattedExpensesPaid: new Intl.NumberFormat("es-EC", {
          style: "currency",
          currency: "USD",
        }).format(item.expensesPaid),
        formattedNetTotal: new Intl.NumberFormat("es-EC", {
          style: "currency",
          currency: "USD",
        }).format(net),
      };
    });

    list.sort((a, b) => b.billedTotal - a.billedTotal || b.pendingInvoices - a.pendingInvoices || b.attended - a.attended || b.total - a.total);

    const totalDoctorExpenses = list.reduce((acc, d) => acc + d.expensesPaid, 0);
    const totalDoctorExpensesCount = list.reduce((acc, d) => acc + d.expensesCount, 0);

    return {
      list,
      unassignedTotal,
      unassignedAttended,
      unassignedPendingInvoices,
      unassignedBilled,
      totalDoctorExpenses,
      totalDoctorExpensesCount,
      formattedTotalDoctorExpenses: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(totalDoctorExpenses),
      formattedUnassignedBilled: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(unassignedBilled),
    };
  }, [periodAppointments, periodExpenses, doctors]);

  // Desglose de Gastos por Área (Clínica, Cursos, General)
  const expenseAreaStats = useMemo(() => {
    let clinicaTotal = 0;
    let clinicaCount = 0;
    let cursosTotal = 0;
    let cursosCount = 0;
    let generalTotal = 0;
    let generalCount = 0;

    periodExpenses.forEach((exp) => {
      const area = exp.resolvedArea || resolveExpenseArea(exp);
      const amt = Number(exp.total || 0);
      if (area === "clinica") {
        clinicaTotal += amt;
        clinicaCount++;
      } else if (area === "cursos") {
        cursosTotal += amt;
        cursosCount++;
      } else {
        generalTotal += amt;
        generalCount++;
      }
    });

    const totalExpenses = clinicaTotal + cursosTotal + generalTotal;
    const totalCount = clinicaCount + cursosCount + generalCount;

    return {
      clinicaTotal,
      clinicaCount,
      cursosTotal,
      cursosCount,
      generalTotal,
      generalCount,
      totalExpenses,
      totalCount,
      formattedClinicaTotal: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(clinicaTotal),
      formattedCursosTotal: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(cursosTotal),
      formattedGeneralTotal: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(generalTotal),
      formattedTotalExpenses: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(totalExpenses),
    };
  }, [periodExpenses]);

  // Aggregate Metrics for Courses
  const courseStats = useMemo(() => {
    const activeOrProgress = courses.filter((c) => c.status === "active" || c.status === "in_progress");
    const totalStudents = courses.reduce((acc, c) => acc + (c.enrolled_count || 0), 0);
    const totalBilledCourses = courses.reduce((acc, c) => acc + (c.billed_amount || 0), 0);
    const totalCourseInvoices = courses.reduce((acc, c) => acc + (c.invoices_count || 0), 0);

    const totalCourseExpenses = expenseAreaStats.cursosTotal;
    const courseExpensesCount = expenseAreaStats.cursosCount;
    const courseProfit = totalBilledCourses - totalCourseExpenses;

    return {
      totalCourses: courses.length,
      activeCoursesCount: activeOrProgress.length,
      totalStudents,
      totalBilledCourses,
      totalCourseInvoices,
      totalCourseExpenses,
      courseExpensesCount,
      courseProfit,
      formattedTotalBilledCourses: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(totalBilledCourses),
      formattedTotalCourseExpenses: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(totalCourseExpenses),
      formattedCourseProfit: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(courseProfit),
    };
  }, [courses, expenseAreaStats]);

  // Aggregate Metrics for Alquiler y Coworking
  const coworkingStats = useMemo(() => {
    const totalRentals = periodRentals.length;
    const completedRentals = periodRentals.filter(
      (r) => r.status === "finalizado" || r.status === "facturado"
    ).length;
    const activeRentals = periodRentals.filter(
      (r) => r.status === "reservado" || r.status === "en_curso"
    ).length;
    const totalHours = periodRentals.reduce(
      (sum, r) => sum + (Number(r.hours) || 0),
      0
    );

    let totalBilled = 0;
    let billedRentalsCount = 0;
    let pendingBillingCount = 0;
    let pendingBillingAmount = 0;

    periodRentals.forEach((r) => {
      const invTotal = Number(r.invoice?.total || 0);
      const isBilled =
        (r.status === "facturado" || Boolean(r.invoice_id)) &&
        (invTotal > 0 || Number(r.total_price || 0) > 0);

      if (isBilled) {
        totalBilled += invTotal > 0 ? invTotal : Number(r.total_price || 0);
        billedRentalsCount++;
      } else if (r.status !== "cancelado") {
        pendingBillingCount++;
        pendingBillingAmount += Number(r.total_price || 0);
      }
    });

    // Desglose por Espacio / Recurso
    const resourceTypes = [
      {
        id: "puesto_trabajo",
        name: "Puesto de Trabajo (Sillón / Box)",
        shortName: "Puesto Dental",
        badgeColor: "bg-teal-50 text-teal-800 border-teal-200",
      },
      {
        id: "clinica_completa",
        name: "Clínica Completa",
        shortName: "Clínica Completa",
        badgeColor: "bg-indigo-50 text-indigo-800 border-indigo-200",
      },
      {
        id: "aula_pequena",
        name: "Aula Pequeña (Capacitaciones)",
        shortName: "Aula Pequeña",
        badgeColor: "bg-amber-50 text-amber-800 border-amber-200",
      },
      {
        id: "aula_grande",
        name: "Aula Grande (Auditorio)",
        shortName: "Aula Grande",
        badgeColor: "bg-purple-50 text-purple-800 border-purple-200",
      },
    ];

    const byResource = resourceTypes.map((res) => {
      const match = periodRentals.filter((r) => r.resource_type === res.id);
      const count = match.length;
      const hours = match.reduce((sum, r) => sum + (Number(r.hours) || 0), 0);
      const completed = match.filter(
        (r) => r.status === "finalizado" || r.status === "facturado"
      ).length;
      let billed = 0;
      let pending = 0;

      match.forEach((r) => {
        const invTotal = Number(r.invoice?.total || 0);
        const isB =
          (r.status === "facturado" || Boolean(r.invoice_id)) &&
          (invTotal > 0 || Number(r.total_price || 0) > 0);

        if (isB) {
          billed += invTotal > 0 ? invTotal : Number(r.total_price || 0);
        } else if (r.status !== "cancelado") {
          pending++;
        }
      });

      return {
        ...res,
        count,
        hours,
        completed,
        pending,
        billed,
        formattedBilled: new Intl.NumberFormat("es-EC", {
          style: "currency",
          currency: "USD",
        }).format(billed),
      };
    });

    return {
      totalRentals,
      completedRentals,
      activeRentals,
      totalHours,
      totalBilled,
      billedRentalsCount,
      pendingBillingCount,
      pendingBillingAmount,
      byResource,
      formattedTotalBilled: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(totalBilled),
      formattedPendingAmount: new Intl.NumberFormat("es-EC", {
        style: "currency",
        currency: "USD",
      }).format(pendingBillingAmount),
    };
  }, [periodRentals]);

  // Consolidado Financiero Global (Clínica + Cursos + Coworking + Otros/General)
  const globalFinancials = useMemo(() => {
    const totalBilled =
      stats.totalBilled +
      courseStats.totalBilledCourses +
      coworkingStats.totalBilled +
      otherBilled;
    const totalExpenses = expenseAreaStats.totalExpenses;
    const netProfit = totalBilled - totalExpenses;

    // Utilidad Clínica (Facturación Clínica - Gastos de Clínica)
    const clinicNetProfit = stats.totalBilled - expenseAreaStats.clinicaTotal;
    // Utilidad Cursos (Facturación Cursos - Gastos de Cursos)
    const coursesNetProfit = courseStats.totalBilledCourses - expenseAreaStats.cursosTotal;
    // Utilidad Coworking
    const coworkingNetProfit = coworkingStats.totalBilled;
    // Utilidad General / Otros (Facturación Otros - Gastos Generales)
    const otherNetProfit = otherBilled - expenseAreaStats.generalTotal;

    return {
      totalBilled,
      totalExpenses,
      netProfit,
      clinicNetProfit,
      coursesNetProfit,
      coworkingNetProfit,
      otherNetProfit,
      otherBilled,
      otherInvoicesCount: periodOtherInvoices.length,
      formattedOtherBilled: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(otherBilled),
      formattedTotalBilled: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(totalBilled),
      formattedTotalExpenses: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(totalExpenses),
      formattedNetProfit: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(netProfit),
      formattedClinicNetProfit: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(clinicNetProfit),
      formattedCoursesNetProfit: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(coursesNetProfit),
      formattedCoworkingNetProfit: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(coworkingNetProfit),
      formattedOtherNetProfit: new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(otherNetProfit),
    };
  }, [
    stats.totalBilled,
    courseStats.totalBilledCourses,
    coworkingStats.totalBilled,
    otherBilled,
    periodOtherInvoices.length,
    expenseAreaStats,
  ]);

  // Navigation handlers
  const handlePrevPeriod = () => {
    if (period === "day") {
      const [y, m, d] = selectedDay.split("-").map(Number);
      const dt = new Date(y, m - 1, d - 1);
      setSelectedDay(dt.toISOString().slice(0, 10));
    } else if (period === "week") {
      const [y, m, d] = selectedDay.split("-").map(Number);
      const dt = new Date(y, m - 1, d - 7);
      setSelectedDay(dt.toISOString().slice(0, 10));
    } else if (period === "month") {
      const [y, m] = selectedMonth.split("-").map(Number);
      const dt = new Date(y, m - 2, 1);
      const nextM = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      setSelectedMonth(nextM);
    } else if (period === "year") {
      setSelectedYear((y) => y - 1);
    }
  };

  const handleNextPeriod = () => {
    if (period === "day") {
      const [y, m, d] = selectedDay.split("-").map(Number);
      const dt = new Date(y, m - 1, d + 1);
      setSelectedDay(dt.toISOString().slice(0, 10));
    } else if (period === "week") {
      const [y, m, d] = selectedDay.split("-").map(Number);
      const dt = new Date(y, m - 1, d + 7);
      setSelectedDay(dt.toISOString().slice(0, 10));
    } else if (period === "month") {
      const [y, m] = selectedMonth.split("-").map(Number);
      const dt = new Date(y, m, 1);
      const nextM = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      setSelectedMonth(nextM);
    } else if (period === "year") {
      setSelectedYear((y) => y + 1);
    }
  };

  // Export to CSV
  const handleExportCSV = () => {
    if (periodAppointments.length === 0) return;

    const headers = [
      "Fecha",
      "Hora",
      "Paciente",
      "Cédula",
      "Teléfono",
      "Doctor",
      "Especialidad",
      "Estado",
      "Motivo",
      "Ficha_Atendida",
      "Facturado"
    ];

    const rows = periodAppointments.map((a) => {
      const dt = new Date(a.starts_at);
      const dateStr = dt.toLocaleDateString("es-EC");
      const timeStr = formatTimeLocal(dt);
      const p = a.patient;
      const doc = a.doctor;
      const billedVal = Number(a.billed_amount || a.invoice?.total || 0);
      return [
        `"${dateStr}"`,
        `"${timeStr}"`,
        `"${p?.full_name || ""}"`,
        `"${p?.document_number || ""}"`,
        `"${p?.phone || ""}"`,
        `"${doc?.full_name || "Sin asignar"}"`,
        `"${doc?.specialty || ""}"`,
        `"${a.status}"`,
        `"${(a.reason || "").replace(/"/g, '""')}"`,
        `"${a.dental_consultation ? "Sí" : "No"}"`,
        `"${billedVal > 0 ? `$${billedVal.toFixed(2)}` : "$0.00"}"`
      ].join(",");
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `resumen_${periodLabel.replace(/\s+/g, "_")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper para agrupar citas facturadas por día y luego por paciente
  const groupAppointmentsByDay = (appts: AppointmentData[]) => {
    const groupsMap = new Map<string, { dateKey: string; dateLabel: string; items: AppointmentData[]; totalBilled: number }>();

    const sorted = [...appts].sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime());

    sorted.forEach((a) => {
      if (!a.starts_at) return;
      const dt = new Date(a.starts_at);
      const pad = (n: number) => String(n).padStart(2, "0");
      const dateKey = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;

      const dateLabel = dt.toLocaleDateString("es-EC", {
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
      });

      const billed = Number(a.billed_amount || a.invoice?.total || 0);

      const group = groupsMap.get(dateKey) || {
        dateKey,
        dateLabel: dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1),
        items: [],
        totalBilled: 0,
      };

      group.items.push(a);
      group.totalBilled += billed;
      groupsMap.set(dateKey, group);
    });

    return Array.from(groupsMap.values());
  };

  // Exportar desglose de citas por día y paciente a CSV
  const handleExportClinicBreakdownCSV = () => {
    let targetAppts = periodAppointments;
    if (breakdownDoctorFilter !== "all") {
      if (breakdownDoctorFilter === "unassigned") {
        targetAppts = targetAppts.filter((a) => !a.doctor_id);
      } else {
        targetAppts = targetAppts.filter((a) => a.doctor_id === breakdownDoctorFilter);
      }
    }

    if (breakdownSearch.trim()) {
      const q = breakdownSearch.toLowerCase();
      targetAppts = targetAppts.filter((a) => {
        const p = a.patient;
        const pName = p?.full_name?.toLowerCase() || "";
        const pDoc = p?.document_number?.toLowerCase() || "";
        const reason = (a.reason || "").toLowerCase();
        return pName.includes(q) || pDoc.includes(q) || reason.includes(q);
      });
    }

    if (targetAppts.length === 0) return;

    const headers = [
      "Fecha",
      "Hora",
      "Paciente",
      "Cedula",
      "Telefono",
      "Doctor",
      "Especialidad",
      "Motivo",
      "Estado",
      "Nro_Factura_SRI",
      "Monto_Facturado"
    ];

    const sorted = [...targetAppts].sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime());
    const rows = sorted.map((a) => {
      const dt = new Date(a.starts_at);
      const p = a.patient;
      const doc = a.doctor;
      const billed = Number(a.billed_amount || a.invoice?.total || 0);
      return [
        `"${dt.toLocaleDateString("es-EC")}"`,
        `"${dt.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" })}"`,
        `"${(p?.full_name || "").replace(/"/g, '""')}"`,
        `"${p?.document_number || ""}"`,
        `"${p?.phone || ""}"`,
        `"${(doc?.full_name || "Sin asignar").replace(/"/g, '""')}"`,
        `"${doc?.specialty || ""}"`,
        `"${(a.reason || "").replace(/"/g, '""')}"`,
        `"${a.status}"`,
        `"${a.invoice?.invoice_number || "Sin facturar"}"`,
        `"${billed > 0 ? `$${billed.toFixed(2)}` : "$0.00"}"`
      ].join(",");
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `desglose_facturacion_citas_${periodLabel.replace(/\s+/g, "_")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-3 pb-6 print:space-y-2 print:pb-0 print:max-w-full">
      {/* Barra Superior Compacta: Resumen */}
      <div className="bg-white px-4 py-2 sm:py-2.5 rounded-2xl border border-lilac-100 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-2 print:border-none print:shadow-none print:p-0 print:mb-1">
        <div className="flex items-center justify-between gap-2 w-full md:w-auto">
          <div>
            <div className="hidden print:block text-xs font-black text-lilac-800 tracking-wider uppercase">
              FACOP ECUADOR QUITO
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-ink-950 tracking-tight">
              Dashboard
            </h1>
          </div>
          <span className="hidden print:inline-block text-[11px] font-semibold text-ink-600 border px-2 py-0.5 rounded-md">
            {periodLabel}
          </span>
        </div>

        {/* Filtros y Acciones */}
        <div className="flex items-center gap-2 flex-wrap print:hidden">
          {/* Tabs Periodo */}
          <div className="flex items-center gap-0.5 p-0.5 bg-lilac-50/80 rounded-xl border border-lilac-100">
            {(["day", "week", "month", "year", "custom"] as const).map((p) => {
              const labels: Record<string, string> = {
                day: "Día",
                week: "Sem",
                month: "Mes",
                year: "Año",
                custom: "Personalizado"
              };
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    period === p
                      ? "bg-lilac-600 text-white shadow-xs"
                      : "text-ink-600 hover:text-ink-900 hover:bg-white/60"
                  }`}
                >
                  {labels[p]}
                </button>
              );
            })}
          </div>

          {/* Navegador de Fecha */}
          {period !== "custom" ? (
            <div className="flex items-center bg-white border border-lilac-200 rounded-xl overflow-hidden p-0.5 shadow-xs text-xs">
              <button
                type="button"
                onClick={handlePrevPeriod}
                className="p-1 hover:bg-lilac-50 rounded-lg text-ink-700 transition"
                title="Período anterior"
              >
                <ChevronLeft size={13} />
              </button>
              <div className="px-2 font-bold text-ink-900 flex items-center gap-1 capitalize whitespace-nowrap text-xs">
                <Calendar size={11} className="text-lilac-600" />
                <span>{periodLabel}</span>
              </div>
              <button
                type="button"
                onClick={handleNextPeriod}
                className="p-1 hover:bg-lilac-50 rounded-lg text-ink-700 transition"
                title="Período siguiente"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-1.5 py-0.5 border border-lilac-200 rounded-lg bg-white font-medium text-xs"
              />
              <span className="text-ink-400 font-semibold">-</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-1.5 py-0.5 border border-lilac-200 rounded-lg bg-white font-medium text-xs"
              />
            </div>
          )}

          {/* Botones de acción */}
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-white border border-lilac-200 text-ink-700 hover:bg-lilac-50 transition-colors shadow-xs"
            title="Descargar reporte en formato Excel/CSV"
          >
            <FileSpreadsheet size={13} className="text-emerald-600" />
            <span className="hidden sm:inline">CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-white border border-lilac-200 text-ink-700 hover:bg-lilac-50 transition-colors shadow-xs"
            title="Imprimir resumen ejecutivo"
          >
            <Printer size={13} className="text-lilac-600" />
            <span className="hidden sm:inline">Imprimir</span>
          </button>
        </div>
      </div>

      {/* RESUMEN FINANCIERO CONSOLIDADO (CLÍNICA + CURSOS + GENERAL) */}
      <div className="bg-slate-900 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 text-white p-3.5 sm:p-4 rounded-2xl border border-slate-800 shadow-md space-y-3">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-lilac-500/20 text-lilac-300 flex items-center justify-center font-bold">
              <PieChart size={16} />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-black text-white tracking-wide uppercase flex items-center gap-2">
                <span>Resumen Financiero Consolidado</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-white/10 text-white/90 border border-white/15">
                  {periodLabel}
                </span>
              </h2>
            </div>
          </div>
        </div>

        {/* 3 Métricas Principales: Facturación Total, Gastos Totales, Utilidad Neta */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {/* Facturación Global */}
          <div className="bg-white/5 border border-white/10 p-3 rounded-xl flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">Facturación Total</span>
              <TrendingUp size={14} className="text-emerald-400" />
            </div>
            <div className="text-2xl font-black text-white mt-1">{globalFinancials.formattedTotalBilled}</div>
            <div className="text-[10px] text-slate-400 mt-1 flex items-center justify-between gap-1 flex-wrap">
              <span>🏥 Clínica: {stats.formattedTotalBilled}</span>
              <span>🎓 Cursos: {courseStats.formattedTotalBilledCourses}</span>
              <span className="text-teal-300">🏢 Coworking: {coworkingStats.formattedTotalBilled}</span>
              {otherBilled > 0 && <span className="text-amber-200">📦 Otros: {globalFinancials.formattedOtherBilled}</span>}
            </div>
          </div>

          {/* Gastos Globales con Desglose */}
          <div className="bg-white/5 border border-white/10 p-3 rounded-xl flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider">Gastos Totales ({expenseAreaStats.totalCount})</span>
              <DollarSign size={14} className="text-amber-400" />
            </div>
            <div className="text-2xl font-black text-amber-300 mt-1">{globalFinancials.formattedTotalExpenses}</div>
            <div className="text-[10px] text-slate-400 mt-1 flex items-center justify-between gap-1 flex-wrap">
              <span className="text-teal-300">🏥 Clínica: {expenseAreaStats.formattedClinicaTotal}</span>
              <span className="text-indigo-300">🎓 Cursos: {expenseAreaStats.formattedCursosTotal}</span>
              <span className="text-amber-300">🏢 General: {expenseAreaStats.formattedGeneralTotal}</span>
            </div>
          </div>

          {/* Utilidad Neta Operativa */}
          <div className={`p-3 rounded-xl border flex flex-col justify-between ${
            globalFinancials.netProfit >= 0
              ? "bg-emerald-950/60 border-emerald-500/40 text-emerald-100"
              : "bg-rose-950/60 border-rose-500/40 text-rose-100"
          }`}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-white/90">Utilidad Neta del Período</span>
              <Coins size={14} className={globalFinancials.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"} />
            </div>
            <div className={`text-2xl font-black mt-1 ${globalFinancials.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
              {globalFinancials.formattedNetProfit}
            </div>
            <div className="text-[10px] text-white/80 mt-1 flex items-center justify-between gap-1 flex-wrap">
              <span>🏥 Clínica: {globalFinancials.formattedClinicNetProfit}</span>
              <span>🎓 Cursos: {globalFinancials.formattedCoursesNetProfit}</span>
              <span className="text-teal-300">🏢 Coworking: {coworkingStats.formattedTotalBilled}</span>
              {otherBilled > 0 && <span className="text-amber-200">📦 Otros: {globalFinancials.formattedOtherNetProfit}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* BLOQUE 1: CLÍNICA */}
      <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-lilac-100 shadow-xs space-y-2.5 print:border-gray-300 print:shadow-none print:p-2">
        <div className="flex items-center justify-between border-b border-lilac-50 pb-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-lilac-900 uppercase tracking-wider">
            <Stethoscope size={15} className="text-lilac-600" />
            <span>CLÍNICA</span>
          </div>
          <span className="text-[11px] text-ink-500 font-medium">{periodLabel}</span>
        </div>

        {/* 4 KPIs de Clínica: Citas, Atenciones, Facturación y Gastos */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 print:grid-cols-4 print:gap-1.5">
          {/* Citas Totales */}
          <div className="bg-lilac-50/40 p-2.5 rounded-xl border border-lilac-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">Citas Totales</div>
              <div className="text-xl font-black text-ink-950 leading-tight mt-0.5">{stats.total}</div>
              <div className="text-[10px] text-ink-500">
                <span className="text-lilac-700 font-semibold">{stats.scheduled} agendadas</span>
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-lilac-100 text-lilac-700 flex items-center justify-center shrink-0">
              <CalendarDays size={13} />
            </div>
          </div>

          {/* Atenciones */}
          <div className="bg-emerald-50/40 p-2.5 rounded-xl border border-emerald-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">Atenciones</div>
              <div className="text-xl font-black text-emerald-700 leading-tight mt-0.5">{stats.attended}</div>
              <div className="text-[10px] text-emerald-800 font-medium">
                {stats.completedConsultations} con evolución
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 size={13} />
            </div>
          </div>

          {/* Facturación */}
          <div className="bg-purple-50/40 p-2.5 rounded-xl border border-purple-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-purple-800 uppercase tracking-wider">Facturación</div>
              <div className="text-xl font-black text-ink-950 leading-tight mt-0.5">{stats.formattedTotalBilled}</div>
              <div className="text-[10px] text-ink-500">
                <span className="text-purple-700 font-semibold">{stats.billedInvoicesCount} facturas</span>
                {stats.pendingInvoices > 0 && (
                  <span className="text-amber-700 font-bold ml-1">· {stats.pendingInvoices} por facturar</span>
                )}
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <TrendingUp size={13} />
            </div>
          </div>

          {/* Gastos de Clínica */}
          <div className="bg-amber-50/40 p-2.5 rounded-xl border border-amber-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-amber-800 uppercase tracking-wider">Gastos Clínica</div>
              <div className="text-xl font-black text-amber-900 leading-tight mt-0.5">{expenseAreaStats.formattedClinicaTotal}</div>
              <div className="text-[10px] text-amber-700 font-medium truncate">
                Utilidad: <b className="text-emerald-800">{globalFinancials.formattedClinicNetProfit}</b>
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <DollarSign size={13} />
            </div>
          </div>
        </div>

        {/* Selector de Vista: Por Odontólogo vs Desglose Facturado (Día y Paciente) */}
        <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-lilac-50">
          <div className="flex items-center gap-1 p-0.5 bg-lilac-50/70 rounded-lg border border-lilac-100 text-xs">
            <button
              type="button"
              onClick={() => setClinicViewMode("doctors")}
              className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                clinicViewMode === "doctors"
                  ? "bg-lilac-700 text-white shadow-xs"
                  : "text-ink-600 hover:text-ink-900"
              }`}
            >
              Por Odontólogo / Especialista
            </button>
            <button
              type="button"
              onClick={() => setClinicViewMode("breakdown")}
              className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition cursor-pointer flex items-center gap-1 ${
                clinicViewMode === "breakdown"
                  ? "bg-lilac-700 text-white shadow-xs"
                  : "text-ink-600 hover:text-ink-900"
              }`}
            >
              <Receipt size={12} />
              <span>Desglose Facturado (Día y Paciente)</span>
            </button>
          </div>

          {clinicViewMode === "breakdown" && (
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={breakdownDoctorFilter}
                onChange={(e) => setBreakdownDoctorFilter(e.target.value)}
                className="text-xs bg-white border border-lilac-200 rounded-lg px-2.5 py-1 text-ink-700 font-medium focus:outline-none"
              >
                <option value="all">Todos los odontólogos ({doctorStats.list.length})</option>
                {doctorStats.list.map((d) => (
                  <option key={d.doctor.id} value={d.doctor.id}>
                    {d.doctor.full_name} ({d.formattedBilled})
                  </option>
                ))}
                {doctorStats.unassignedTotal > 0 && (
                  <option value="unassigned">Sin doctor asignado ({doctorStats.formattedUnassignedBilled})</option>
                )}
              </select>

              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  type="text"
                  placeholder="Buscar paciente o motivo..."
                  value={breakdownSearch}
                  onChange={(e) => setBreakdownSearch(e.target.value)}
                  className="text-xs bg-white border border-lilac-200 rounded-lg pl-7 pr-2.5 py-1 text-ink-700 focus:outline-none w-40 sm:w-52"
                />
              </div>

              <button
                type="button"
                onClick={handleExportClinicBreakdownCSV}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg transition cursor-pointer"
                title="Descargar este desglose en formato CSV / Excel"
              >
                <Download size={12} />
                <span>Exportar CSV</span>
              </button>
            </div>
          )}
        </div>

        {clinicViewMode === "doctors" ? (
          /* Tabla Desempeño por Doctor con filas expandibles para ver desglose por día y paciente */
          <div className="overflow-x-auto pt-1">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-lilac-100 text-ink-400 font-bold uppercase text-[10px]">
                  <th className="pb-1 font-semibold">Doctor / Odontólogo</th>
                  <th className="pb-1 text-center font-semibold">Citas Asignadas</th>
                  <th className="pb-1 text-center font-semibold">Atenciones</th>
                  <th className="pb-1 text-center font-semibold text-amber-700">Por Facturar</th>
                  <th className="pb-1 text-right font-bold text-ink-900">Total Facturado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lilac-50/70">
                {doctorStats.list.map((item) => {
                  const isExpanded = expandedDoctorId === item.doctor.id;
                  const doctorAppts = periodAppointments.filter((a) => a.doctor_id === item.doctor.id);
                  const doctorDays = isExpanded ? groupAppointmentsByDay(doctorAppts) : [];

                  return (
                    <React.Fragment key={item.doctor.id}>
                      <tr
                        onClick={() => setExpandedDoctorId(isExpanded ? null : item.doctor.id)}
                        className={`hover:bg-lilac-50/40 transition cursor-pointer ${isExpanded ? "bg-lilac-50/50" : ""}`}
                        title="Haz clic para ver el desglose por día y paciente"
                      >
                        <td className="py-2 pr-2">
                          <div className="flex items-center gap-2">
                            {item.doctor.photo_url ? (
                              <img
                                src={item.doctor.photo_url}
                                alt={item.doctor.full_name}
                                className="w-5 h-5 rounded-full object-cover border border-lilac-200 shrink-0"
                              />
                            ) : (
                              <div className="w-5 h-5 rounded-full bg-lilac-100 text-lilac-700 flex items-center justify-center font-bold text-[9px] shrink-0">
                                {item.doctor.full_name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <div className="font-bold text-ink-900 leading-tight text-xs flex items-center gap-1">
                                <span>{item.doctor.full_name}</span>
                                <span className="inline-flex items-center text-[10px] text-lilac-700 font-medium">
                                  <ChevronDown size={12} className={`transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
                                </span>
                              </div>
                              <div className="text-[10px] text-ink-400 leading-tight">{item.doctor.specialty || "Odontología General"}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2 text-center font-bold text-ink-900">{item.total}</td>
                        <td className="py-2 text-center">
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 text-[10px]">
                            {item.attended}
                          </span>
                        </td>
                        <td className="py-2 text-center">
                          {item.pendingInvoices > 0 ? (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-amber-700 bg-amber-50 border border-amber-200 text-[10px]" title={`${item.pendingInvoices} atención(es) pendientes por facturar`}>
                              {item.pendingInvoices}
                            </span>
                          ) : (
                            <span className="text-[10px] text-ink-300 font-medium">0</span>
                          )}
                        </td>
                        <td className="py-2 text-right">
                          <div className="font-extrabold text-ink-950 text-xs">
                            {item.formattedBilled}
                          </div>
                          <div className="text-[10px] text-lilac-600 font-semibold">
                            {isExpanded ? "Ocultar desglose" : "Ver desglose"}
                          </div>
                        </td>
                      </tr>

                      {/* Desglose Expandible del Doctor: Agrupado por Día y Paciente */}
                      {isExpanded && (
                        <tr className="bg-lilac-50/20">
                          <td colSpan={5} className="p-3 sm:p-4 border-y border-lilac-100">
                            <div className="bg-white border border-lilac-200/80 rounded-xl p-3 sm:p-3.5 space-y-3 shadow-xs">
                              <div className="flex items-center justify-between border-b border-lilac-100/70 pb-2 flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <Receipt size={14} className="text-lilac-600" />
                                  <span className="font-bold text-ink-900 text-xs">
                                    Desglose Facturado por Día y Paciente — {item.doctor.full_name}
                                  </span>
                                  <span className="text-[10px] text-ink-500 font-medium">({periodLabel})</span>
                                </div>
                                <div className="flex items-center gap-3 text-xs">
                                  <span className="font-extrabold text-emerald-800">
                                    Total Facturado: {item.formattedBilled}
                                  </span>
                                  <Link
                                    href={`/erp/cursos/profesores?id=${item.doctor.id}`}
                                    className="text-[11px] font-bold text-lilac-700 hover:underline flex items-center gap-1"
                                  >
                                    <span>Ficha de Especialista</span>
                                    <ArrowUpRight size={11} />
                                  </Link>
                                </div>
                              </div>

                              {doctorDays.length === 0 ? (
                                <div className="text-center py-3 text-ink-400 italic text-xs">
                                  No hay atenciones ni facturación registradas para este doctor en este período ({periodLabel}).
                                </div>
                              ) : (
                                <div className="space-y-2.5">
                                  {doctorDays.map((day) => (
                                    <div key={day.dateKey} className="border border-lilac-100 rounded-xl overflow-hidden">
                                      <div className="bg-lilac-50/70 px-3 py-1.5 flex items-center justify-between border-b border-lilac-100 text-xs flex-wrap gap-1">
                                        <div className="flex items-center gap-1.5 font-bold text-lilac-950">
                                          <Calendar size={12} className="text-lilac-600" />
                                          <span className="capitalize">{day.dateLabel}</span>
                                        </div>
                                        <div className="text-[11px] font-extrabold text-emerald-800">
                                          Subtotal Día: ${day.totalBilled.toFixed(2)}{" "}
                                          <span className="text-[10px] text-ink-400 font-normal">({day.items.length} atención{day.items.length !== 1 ? "es" : ""})</span>
                                        </div>
                                      </div>

                                      <div className="divide-y divide-lilac-50/80 bg-white">
                                        {day.items.map((appt) => {
                                          const p = appt.patient;
                                          const billed = Number(appt.billed_amount || appt.invoice?.total || 0);
                                          const inv = appt.invoice;
                                          const dt = new Date(appt.starts_at);
                                          const timeStr = dt.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });

                                          return (
                                            <div key={appt.id} className="p-2.5 flex items-center justify-between gap-3 text-xs hover:bg-lilac-50/20 transition">
                                              <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="text-[10px] font-mono font-semibold text-ink-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                                                  {timeStr}
                                                </span>
                                                <div className="min-w-0">
                                                  <div className="font-bold text-ink-950 truncate">
                                                    {p?.full_name || "Paciente sin nombre"}
                                                  </div>
                                                  <div className="text-[10px] text-ink-500 truncate flex items-center gap-2">
                                                    {p?.document_number && <span>C.I. {p.document_number}</span>}
                                                    {p?.phone && <span>· Tel: {p.phone}</span>}
                                                    {appt.reason && <span className="text-ink-400 italic">· {appt.reason}</span>}
                                                  </div>
                                                </div>
                                              </div>

                                              <div className="text-right shrink-0">
                                                {inv && billed > 0 ? (
                                                  <div>
                                                    <div className="font-extrabold text-emerald-800 text-xs">
                                                      ${billed.toFixed(2)}
                                                    </div>
                                                    <Link
                                                      href={`/erp/facturacion/${inv.id}`}
                                                      className="text-[10px] text-lilac-700 hover:underline font-mono"
                                                    >
                                                      #{inv.invoice_number}
                                                    </Link>
                                                  </div>
                                                ) : appt.status === "attended" ? (
                                                  <span className="inline-block px-1.5 py-0.5 text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded">
                                                    Por facturar
                                                  </span>
                                                ) : (
                                                  <span className="text-[10px] text-ink-300 font-medium">Sin facturar</span>
                                                )}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}

                {/* Doctor no asignado con fila expandible */}
                {doctorStats.unassignedTotal > 0 && (
                  <React.Fragment>
                    <tr
                      onClick={() => setExpandedDoctorId(expandedDoctorId === "unassigned" ? null : "unassigned")}
                      className={`bg-amber-50/30 hover:bg-amber-50/50 transition cursor-pointer ${expandedDoctorId === "unassigned" ? "bg-amber-50/70" : ""}`}
                    >
                      <td className="py-2 pr-2 font-medium text-amber-800 flex items-center gap-2">
                        <div className="w-5 h-5 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-[9px] shrink-0">
                          ?
                        </div>
                        <div>
                          <div className="font-bold text-amber-900 leading-tight text-xs flex items-center gap-1">
                            <span>Sin doctor asignado</span>
                            <ChevronDown size={12} className={`transition-transform duration-200 ${expandedDoctorId === "unassigned" ? "rotate-180" : ""}`} />
                          </div>
                          <div className="text-[10px] text-amber-700 leading-tight">Pendientes de asignación</div>
                        </div>
                      </td>
                      <td className="py-2 text-center font-bold text-amber-900">{doctorStats.unassignedTotal}</td>
                      <td className="py-2 text-center font-bold text-emerald-700">{doctorStats.unassignedAttended}</td>
                      <td className="py-2 text-center">
                        {doctorStats.unassignedPendingInvoices > 0 ? (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-amber-700 bg-amber-50 border border-amber-200 text-[10px]">
                            {doctorStats.unassignedPendingInvoices}
                          </span>
                        ) : (
                          <span className="text-[10px] text-ink-300 font-medium">0</span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <div className="font-extrabold text-amber-900 text-xs">
                          {doctorStats.formattedUnassignedBilled}
                        </div>
                        <div className="text-[10px] text-amber-700 font-semibold">
                          {expandedDoctorId === "unassigned" ? "Ocultar desglose" : "Ver desglose"}
                        </div>
                      </td>
                    </tr>

                    {expandedDoctorId === "unassigned" && (
                      <tr className="bg-amber-50/20">
                        <td colSpan={5} className="p-3 sm:p-4 border-y border-amber-100">
                          <div className="bg-white border border-amber-200 rounded-xl p-3 space-y-3 shadow-xs">
                            <div className="flex items-center justify-between border-b border-amber-100 pb-2">
                              <span className="font-bold text-amber-900 text-xs">
                                Desglose de Citas sin Doctor Asignado
                              </span>
                              <span className="font-extrabold text-amber-900 text-xs">
                                Total: {doctorStats.formattedUnassignedBilled}
                              </span>
                            </div>

                            {(() => {
                              const unassignedAppts = periodAppointments.filter((a) => !a.doctor_id);
                              const unassignedDays = groupAppointmentsByDay(unassignedAppts);
                              if (unassignedDays.length === 0) {
                                return (
                                  <div className="text-center py-2 text-xs text-ink-400 italic">
                                    No hay citas sin doctor en este período.
                                  </div>
                                );
                              }
                              return (
                                <div className="space-y-2">
                                  {unassignedDays.map((day) => (
                                    <div key={day.dateKey} className="border border-amber-100 rounded-lg overflow-hidden">
                                      <div className="bg-amber-50/60 px-3 py-1 flex items-center justify-between text-xs font-bold text-amber-900">
                                        <span>{day.dateLabel}</span>
                                        <span>Subtotal: ${day.totalBilled.toFixed(2)}</span>
                                      </div>
                                      <div className="divide-y divide-amber-50 bg-white">
                                        {day.items.map((appt) => (
                                          <div key={appt.id} className="p-2 flex items-center justify-between text-xs">
                                            <div>
                                              <span className="font-bold text-ink-900">{appt.patient?.full_name || "Sin nombre"}</span>
                                              <span className="text-[10px] text-ink-400 ml-2">{appt.reason || "Sin motivo"}</span>
                                            </div>
                                            <div className="font-bold text-emerald-800">
                                              ${Number(appt.billed_amount || appt.invoice?.total || 0).toFixed(2)}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                )}

                {doctorStats.list.length === 0 && doctorStats.unassignedTotal === 0 && (
                  <tr>
                    <td colSpan={5} className="py-3 text-center text-xs text-ink-400 italic">
                      No hay registro de citas ni doctores en este período ({periodLabel}).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Vista de Desglose Facturado General: Agrupado por Día y Paciente */
          <div className="space-y-3 pt-1">
            {(() => {
              let targetAppts = periodAppointments;
              if (breakdownDoctorFilter !== "all") {
                if (breakdownDoctorFilter === "unassigned") {
                  targetAppts = targetAppts.filter((a) => !a.doctor_id);
                } else {
                  targetAppts = targetAppts.filter((a) => a.doctor_id === breakdownDoctorFilter);
                }
              }

              if (breakdownSearch.trim()) {
                const q = breakdownSearch.toLowerCase();
                targetAppts = targetAppts.filter((a) => {
                  const p = a.patient;
                  const pName = p?.full_name?.toLowerCase() || "";
                  const pDoc = p?.document_number?.toLowerCase() || "";
                  const reason = (a.reason || "").toLowerCase();
                  const docName = (a.doctor?.full_name || "").toLowerCase();
                  return pName.includes(q) || pDoc.includes(q) || reason.includes(q) || docName.includes(q);
                });
              }

              const dayGroups = groupAppointmentsByDay(targetAppts);
              const totalBilledFiltered = targetAppts.reduce((sum, a) => sum + (Number(a.billed_amount || a.invoice?.total || 0)), 0);

              if (dayGroups.length === 0) {
                return (
                  <div className="py-6 text-center text-xs text-ink-400 italic bg-lilac-50/20 border border-lilac-100 rounded-xl">
                    No se encontraron atenciones ni facturación con los filtros seleccionados para este período ({periodLabel}).
                  </div>
                );
              }

              return (
                <div className="space-y-2.5">
                  {/* Resumen del desglose */}
                  <div className="bg-lilac-50/40 border border-lilac-100 rounded-xl px-3 py-2 flex items-center justify-between text-xs flex-wrap gap-2">
                    <span className="text-ink-600 font-medium">
                      Mostrando <b>{targetAppts.length}</b> atención{targetAppts.length !== 1 ? "es" : ""} en <b>{dayGroups.length}</b> día{dayGroups.length !== 1 ? "s" : ""} con registro clínico.
                    </span>
                    <span className="font-extrabold text-emerald-800 text-xs sm:text-sm">
                      Total Facturado: ${totalBilledFiltered.toFixed(2)}
                    </span>
                  </div>

                  {/* Listado de Días con Pacientes */}
                  <div className="space-y-2.5">
                    {dayGroups.map((day) => (
                      <div key={day.dateKey} className="border border-lilac-100 rounded-2xl overflow-hidden shadow-2xs">
                        <div className="bg-lilac-50/70 px-3.5 py-2 flex items-center justify-between border-b border-lilac-100 text-xs flex-wrap gap-1">
                          <div className="flex items-center gap-2 font-bold text-ink-950">
                            <Calendar size={13} className="text-lilac-600" />
                            <span className="capitalize">{day.dateLabel}</span>
                          </div>
                          <div className="text-xs font-black text-emerald-800">
                            Subtotal Día: ${day.totalBilled.toFixed(2)}{" "}
                            <span className="text-[10px] text-ink-400 font-normal">({day.items.length} atención{day.items.length !== 1 ? "es" : ""})</span>
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs bg-white">
                            <thead>
                              <tr className="border-b border-lilac-50 text-[10px] font-bold text-ink-400 uppercase bg-slate-50/50">
                                <th className="py-1.5 px-3">Hora</th>
                                <th className="py-1.5 px-3">Paciente</th>
                                <th className="py-1.5 px-3">Doctor / Odontólogo</th>
                                <th className="py-1.5 px-3">Motivo de Consulta</th>
                                <th className="py-1.5 px-3 text-center">Estado</th>
                                <th className="py-1.5 px-3 text-right">Facturación SRI</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-lilac-50/60">
                              {day.items.map((appt) => {
                                const p = appt.patient;
                                const doc = appt.doctor;
                                const billed = Number(appt.billed_amount || appt.invoice?.total || 0);
                                const inv = appt.invoice;
                                const dt = new Date(appt.starts_at);
                                const timeStr = dt.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });

                                return (
                                  <tr key={appt.id} className="hover:bg-lilac-50/20 transition">
                                    <td className="py-2 px-3 font-mono font-semibold text-ink-500 whitespace-nowrap text-[11px]">
                                      {timeStr}
                                    </td>
                                    <td className="py-2 px-3">
                                      <div className="font-bold text-ink-950">{p?.full_name || "Paciente no especificado"}</div>
                                      <div className="text-[10px] text-ink-400">
                                        {p?.document_number && <span>C.I. {p.document_number}</span>}
                                        {p?.phone && <span> · {p.phone}</span>}
                                      </div>
                                    </td>
                                    <td className="py-2 px-3">
                                      <div className="font-semibold text-ink-800">{doc?.full_name || "Sin asignar"}</div>
                                      <div className="text-[10px] text-ink-400">{doc?.specialty || "Odontología"}</div>
                                    </td>
                                    <td className="py-2 px-3 text-ink-600 max-w-xs truncate">
                                      {appt.reason || <span className="text-ink-300 italic">—</span>}
                                    </td>
                                    <td className="py-2 px-3 text-center whitespace-nowrap">
                                      {appt.status === "attended" && (
                                        <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 text-[10px]">
                                          Atendida
                                        </span>
                                      )}
                                      {appt.status === "scheduled" && (
                                        <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-lilac-700 bg-lilac-50 border border-lilac-200 text-[10px]">
                                          Agendada
                                        </span>
                                      )}
                                      {appt.status === "no_show" && (
                                        <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-amber-700 bg-amber-50 border border-amber-200 text-[10px]">
                                          No asistió
                                        </span>
                                      )}
                                      {appt.status === "cancelled" && (
                                        <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-rose-700 bg-rose-50 border border-rose-200 text-[10px]">
                                          Cancelada
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap">
                                      {inv && billed > 0 ? (
                                        <div>
                                          <div className="font-extrabold text-emerald-800 text-xs">
                                            ${billed.toFixed(2)}
                                          </div>
                                          <Link
                                            href={`/erp/facturacion/${inv.id}`}
                                            className="text-[10px] text-lilac-700 hover:underline font-mono"
                                          >
                                            #{inv.invoice_number}
                                          </Link>
                                        </div>
                                      ) : appt.status === "attended" ? (
                                        <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200">
                                          Por facturar
                                        </span>
                                      ) : (
                                        <span className="text-[10px] text-ink-300 font-medium">Sin facturar</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* BLOQUE 2: CURSOS */}
      <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-indigo-100 shadow-xs space-y-2.5 print:border-gray-300 print:shadow-none print:p-2">
        <div className="flex items-center justify-between border-b border-indigo-50 pb-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900 uppercase tracking-wider">
            <GraduationCap size={15} className="text-indigo-600" />
            <span>CURSOS</span>
          </div>
        </div>

        {/* 4 KPIs de Cursos: Activos, Alumnos, Facturación y Gastos */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 print:grid-cols-4 print:gap-1.5">
          {/* Cursos Activos */}
          <div className="bg-indigo-50/40 p-2.5 rounded-xl border border-indigo-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-indigo-900 uppercase tracking-wider">Cursos Activos</div>
              <div className="text-xl font-black text-indigo-950 leading-tight mt-0.5">{courseStats.activeCoursesCount}</div>
              <div className="text-[10px] text-indigo-700 font-medium">
                En ejecución / abiertos
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <GraduationCap size={13} />
            </div>
          </div>

          {/* Alumnos Matriculados */}
          <div className="bg-blue-50/40 p-2.5 rounded-xl border border-blue-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-blue-900 uppercase tracking-wider">Alumnos</div>
              <div className="text-xl font-black text-blue-950 leading-tight mt-0.5">{courseStats.totalStudents}</div>
              <div className="text-[10px] text-blue-700 font-medium">
                Matriculados
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Users size={13} />
            </div>
          </div>

          {/* Facturación Cursos */}
          <div className="bg-emerald-50/40 p-2.5 rounded-xl border border-emerald-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-emerald-900 uppercase tracking-wider">Facturación</div>
              <div className="text-xl font-black text-emerald-700 leading-tight mt-0.5">{courseStats.formattedTotalBilledCourses}</div>
              <div className="text-[10px] text-emerald-800 font-medium">
                {courseStats.totalCourseInvoices} cobros
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <TrendingUp size={13} />
            </div>
          </div>

          {/* Gastos Cursos */}
          <div className="bg-amber-50/40 p-2.5 rounded-xl border border-amber-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-amber-900 uppercase tracking-wider">Gastos Cursos</div>
              <div className="text-xl font-black text-amber-900 leading-tight mt-0.5">{courseStats.formattedTotalCourseExpenses}</div>
              <div className="text-[10px] text-amber-700 font-medium truncate">
                Utilidad: <b className="text-emerald-800">{globalFinancials.formattedCoursesNetProfit}</b>
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <DollarSign size={13} />
            </div>
          </div>
        </div>

        {/* Tabla Resumen de Cursos */}
        <div className="overflow-x-auto pt-1">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-indigo-100 text-ink-400 font-bold uppercase text-[10px]">
                <th className="pb-1 font-semibold">Curso</th>
                <th className="pb-1 text-center font-semibold">Estado</th>
                <th className="pb-1 text-center font-semibold">Fechas (Inicio - Fin)</th>
                <th className="pb-1 text-center font-semibold">Alumnos</th>
                <th className="pb-1 text-right font-bold text-ink-900">Total Facturado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-indigo-50/60">
              {courses.map((c) => {
                const badge = COURSE_STATUS_CONFIG[c.status] || COURSE_STATUS_CONFIG.draft;

                return (
                  <tr key={c.id} className="hover:bg-indigo-50/20 transition">
                    <td className="py-1 pr-2">
                      <div className="font-bold text-ink-900 leading-tight flex items-center gap-1.5 text-xs">
                        <BookOpen size={11} className="text-indigo-600 shrink-0" />
                        <span>{c.name}</span>
                      </div>
                      <div className="text-[10px] text-ink-400 pl-4">
                        {c.modules_count > 0 ? `${c.modules_count} módulos programados` : "Módulos por definir"}
                      </div>
                    </td>
                    <td className="py-1 text-center">
                      <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold border ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-1 text-center text-ink-600 font-medium text-[11px] whitespace-nowrap">
                      {formatDateShort(c.start_date)} - {formatDateShort(c.end_date)}
                    </td>
                    <td className="py-1 text-center">
                      <span className="font-bold text-xs text-ink-900">
                        {c.enrolled_count}
                      </span>
                    </td>
                    <td className="py-1 text-right">
                      <div className="font-extrabold text-ink-950 text-xs">
                        {c.formatted_billed}
                      </div>
                      <div className="text-[10px] text-ink-400">
                        {c.invoices_count > 0 ? `${c.invoices_count} factura(s)` : "Sin facturas"}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {courses.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-3 text-center text-xs text-ink-400 italic">
                    No se han registrado cursos en el sistema actualmente.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* BLOQUE 3: ALQUILER Y COWORKING */}
      <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-teal-100 shadow-xs space-y-2.5 print:border-gray-300 print:shadow-none print:p-2">
        <div className="flex items-center justify-between border-b border-teal-50 pb-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900 uppercase tracking-wider">
            <Building2 size={15} className="text-teal-600" />
            <span>ALQUILER Y COWORKING</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-ink-500 font-medium">{periodLabel}</span>
            <Link
              href="/erp/coworking"
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-0.5 rounded-lg transition"
            >
              <span>Ir a Agenda Coworking</span>
              <ArrowUpRight size={11} />
            </Link>
          </div>
        </div>

        {/* 4 KPIs de Coworking: Reservas, Completadas, Facturación y Por Facturar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 print:grid-cols-4 print:gap-1.5">
          {/* Reservas Totales */}
          <div className="bg-teal-50/40 p-2.5 rounded-xl border border-teal-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-teal-900 uppercase tracking-wider">Reservas Totales</div>
              <div className="text-xl font-black text-teal-950 leading-tight mt-0.5">{coworkingStats.totalRentals}</div>
              <div className="text-[10px] text-teal-700 font-medium">
                {coworkingStats.totalHours > 0 ? `${coworkingStats.totalHours.toFixed(1)} hrs reservadas` : "0 hrs registradas"}
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
              <CalendarDays size={13} />
            </div>
          </div>

          {/* Atenciones / Completadas */}
          <div className="bg-emerald-50/40 p-2.5 rounded-xl border border-emerald-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-emerald-900 uppercase tracking-wider">Completadas</div>
              <div className="text-xl font-black text-emerald-700 leading-tight mt-0.5">{coworkingStats.completedRentals}</div>
              <div className="text-[10px] text-emerald-800 font-medium">
                {coworkingStats.activeRentals} en curso / agendadas
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 size={13} />
            </div>
          </div>

          {/* Facturación Coworking */}
          <div className="bg-purple-50/40 p-2.5 rounded-xl border border-purple-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-purple-900 uppercase tracking-wider">Facturación</div>
              <div className="text-xl font-black text-purple-950 leading-tight mt-0.5">{coworkingStats.formattedTotalBilled}</div>
              <div className="text-[10px] text-purple-700 font-medium">
                {coworkingStats.billedRentalsCount} facturas emitidas
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <TrendingUp size={13} />
            </div>
          </div>

          {/* Por Facturar */}
          <div className="bg-amber-50/40 p-2.5 rounded-xl border border-amber-100 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold text-amber-900 uppercase tracking-wider">Por Facturar</div>
              <div className="text-xl font-black text-amber-900 leading-tight mt-0.5">{coworkingStats.pendingBillingCount}</div>
              <div className="text-[10px] text-amber-700 font-medium truncate">
                Por cobrar: <b className="text-amber-800">{coworkingStats.formattedPendingAmount}</b>
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <DollarSign size={13} />
            </div>
          </div>
        </div>

        {/* Tabla Resumen de Coworking */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-teal-50/70 rounded-lg border border-teal-100 text-xs">
              <button
                type="button"
                onClick={() => setCoworkingViewMode("spaces")}
                className={`px-2 py-0.5 rounded-md font-bold text-[11px] transition ${
                  coworkingViewMode === "spaces"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-ink-600 hover:text-ink-900"
                }`}
              >
                Por Espacio / Recurso
              </button>
              <button
                type="button"
                onClick={() => setCoworkingViewMode("rentals")}
                className={`px-2 py-0.5 rounded-md font-bold text-[11px] transition ${
                  coworkingViewMode === "rentals"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-ink-600 hover:text-ink-900"
                }`}
              >
                Detalle de Reservas ({periodRentals.length})
              </button>
            </div>
          </div>

          {coworkingViewMode === "spaces" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-teal-100 text-ink-400 font-bold uppercase text-[10px]">
                    <th className="pb-1 font-semibold">Espacio / Recurso</th>
                    <th className="pb-1 text-center font-semibold">Reservas</th>
                    <th className="pb-1 text-center font-semibold">Horas Alquiladas</th>
                    <th className="pb-1 text-center font-semibold">Completadas</th>
                    <th className="pb-1 text-center font-semibold text-amber-700">Por Facturar</th>
                    <th className="pb-1 text-right font-bold text-ink-900">Total Facturado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-teal-50/70">
                  {coworkingStats.byResource.map((res) => (
                    <tr key={res.id} className="hover:bg-teal-50/20 transition">
                      <td className="py-1.5 pr-2">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-xs font-bold border ${res.badgeColor}`}>
                            {res.id === "puesto_trabajo" ? <Stethoscope size={12} /> :
                             res.id === "clinica_completa" ? <Building2 size={12} /> :
                             res.id === "aula_pequena" ? <Presentation size={12} /> :
                             <GraduationCap size={12} />}
                          </span>
                          <div>
                            <div className="font-bold text-ink-900 text-xs">{res.name}</div>
                            <div className="text-[10px] text-ink-400">
                              {res.id === "puesto_trabajo" ? "Sillón odontológico equipado" :
                               res.id === "clinica_completa" ? "Instalaciones clínicas integrales" :
                               res.id === "aula_pequena" ? "Capacitaciones y grupos reducidos" :
                               "Auditorio académico de conferencias"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-1.5 text-center font-bold text-ink-900">{res.count}</td>
                      <td className="py-1.5 text-center font-medium text-ink-700 text-[11px]">
                        {res.hours > 0 ? `${res.hours.toFixed(1)} hrs` : "0 hrs"}
                      </td>
                      <td className="py-1.5 text-center">
                        <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 text-[10px]">
                          {res.completed}
                        </span>
                      </td>
                      <td className="py-1.5 text-center">
                        {res.pending > 0 ? (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded font-bold text-amber-700 bg-amber-50 border border-amber-200 text-[10px]">
                            {res.pending}
                          </span>
                        ) : (
                          <span className="text-[10px] text-ink-300 font-medium">0</span>
                        )}
                      </td>
                      <td className="py-1.5 text-right font-extrabold text-ink-950 text-xs">
                        {res.formattedBilled}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-teal-100 text-ink-400 font-bold uppercase text-[10px]">
                    <th className="pb-1 font-semibold">Doctor / Profesional</th>
                    <th className="pb-1 font-semibold">Espacio</th>
                    <th className="pb-1 text-center font-semibold">Fecha y Horario</th>
                    <th className="pb-1 text-center font-semibold">Horas</th>
                    <th className="pb-1 text-center font-semibold">Estado</th>
                    <th className="pb-1 text-right font-bold text-ink-900">Facturación / Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-teal-50/70">
                  {periodRentals.map((rental) => {
                    const isBilled = rental.status === "facturado" || Boolean(rental.invoice_id);
                    const billedAmount = rental.invoice ? rental.invoice.total : rental.total_price;
                    return (
                      <tr key={rental.id} className="hover:bg-teal-50/20 transition">
                        <td className="py-1.5 pr-2">
                          <div className="font-bold text-ink-900 text-xs">{rental.doctor_name}</div>
                          {rental.doctor_document && (
                            <div className="text-[10px] text-ink-400">{rental.doctor_document}</div>
                          )}
                        </td>
                        <td className="py-1.5 pr-2">
                          <span className="text-[11px] font-semibold text-ink-700">
                            {rental.resource_type === "puesto_trabajo" ? "Puesto Dental (Sillón)" :
                             rental.resource_type === "clinica_completa" ? "Clínica Completa" :
                             rental.resource_type === "aula_pequena" ? "Aula Pequeña" :
                             "Aula Grande"}
                          </span>
                        </td>
                        <td className="py-1.5 text-center text-[11px] text-ink-600 font-medium whitespace-nowrap">
                          <div>{formatDateShort(rental.rental_date)}</div>
                          <div className="text-[10px] text-ink-400">{rental.start_time?.slice(0, 5)} - {rental.end_time?.slice(0, 5)}</div>
                        </td>
                        <td className="py-1.5 text-center font-bold text-ink-900">
                          {rental.hours}h
                        </td>
                        <td className="py-1.5 text-center">
                          <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold border ${
                            rental.status === "facturado" ? "bg-teal-50 text-teal-800 border-teal-200" :
                            rental.status === "finalizado" ? "bg-emerald-50 text-emerald-800 border-emerald-200" :
                            rental.status === "en_curso" ? "bg-amber-50 text-amber-800 border-amber-200" :
                            rental.status === "cancelado" ? "bg-rose-50 text-rose-800 border-rose-200" :
                            "bg-blue-50 text-blue-800 border-blue-200"
                          }`}>
                            {rental.status === "facturado" ? "Facturado" :
                             rental.status === "finalizado" ? "Finalizado" :
                             rental.status === "en_curso" ? "En curso" :
                             rental.status === "cancelado" ? "Cancelado" : "Reservado"}
                          </span>
                        </td>
                        <td className="py-1.5 text-right">
                          <div className="font-extrabold text-ink-950 text-xs">
                            ${Number(billedAmount || 0).toFixed(2)}
                          </div>
                          {isBilled ? (
                            <div className="text-[10px] text-teal-700 font-mono">
                              #{rental.invoice_number || rental.invoice?.invoice_number || "Facturado"}
                            </div>
                          ) : (
                            <div className="text-[10px] text-amber-600 font-medium">
                              Por facturar
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {periodRentals.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-3 text-center text-xs text-ink-400 italic">
                        No hay reservas de coworking en este período ({periodLabel}).
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
