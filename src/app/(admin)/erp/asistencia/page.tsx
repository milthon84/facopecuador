import { createAdminClient } from "@/lib/supabase/admin";
import { getCachedUserAndPermissions } from "@/lib/auth-cache";
import { getCachedAttendanceConfig } from "@/lib/catalog-cache";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import { ecuadorDateOf, ecuadorRangeToUtc } from "@/lib/ecuador-time";
import AttendanceAdminClient from "./AttendanceAdminClient";
import type { AttendanceOfficeSettings, AttendanceShift, AttendancePunch } from "@/lib/attendance";

export const dynamic = "force-dynamic";

export default async function AsistenciaPage() {
  const [, canEdit, authData, cachedConfig] = await Promise.all([
    assertPermission("/erp/asistencia"),
    hasWritePermission("/erp/asistencia"),
    getCachedUserAndPermissions(),
    getCachedAttendanceConfig(),
  ]);

  const user = authData.user;
  const supabase = createAdminClient();
  const today = ecuadorDateOf(new Date());

  // Rango inicial: inicio de mes hasta hoy
  const monthStart = today.substring(0, 7) + "-01";
  const { fromIso } = ecuadorRangeToUtc(monthStart, today);

  const isAdmin = authData.role === "admin";

  const [profilesRes, punchesRes] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("id, full_name, role")
      .eq("is_active", true)
      .order("full_name"),
    isAdmin
      ? supabase
          .from("attendance_punches")
          .select("*")
          .gte("punched_at", fromIso)
          .order("punched_at", { ascending: false })
      : supabase
          .from("attendance_punches")
          .select("*")
          .eq("user_id", user?.id || "")
          .gte("punched_at", fromIso)
          .order("punched_at", { ascending: false }),
  ]);

  const officeSettings: AttendanceOfficeSettings = cachedConfig.officeSettings;
  const shift: AttendanceShift = cachedConfig.activeShift;

  const allProfiles = profilesRes.data || [];
  const punches: AttendancePunch[] = punchesRes.data || [];

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <AttendanceAdminClient
        initialTodayDate={today}
        initialOfficeSettings={officeSettings}
        initialShift={shift}
        initialPunches={punches}
        allProfiles={allProfiles}
        canEdit={canEdit}
        currentUserId={user?.id || ""}
      />
    </div>
  );
}
