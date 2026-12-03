import { unstable_cache } from "next/cache";
import { createAdminClient } from "./supabase/admin";
import { getExpenseAccountsCatalog } from "./expense-accounts-server";
import type { DoorSettingsDef } from "./ewelink";
import type { AttendanceOfficeSettings, AttendanceShift } from "./attendance";

export const CACHE_TAGS = {
  SRI_CONFIG: "sri-config",
  ACCOUNTS: "accounts",
  CLOSURES: "closures",
  BANK_ACCOUNTS: "bank-accounts",
  SERVICES: "services",
  INVENTORY_META: "inventory-meta",
  DOOR_SETTINGS: "door-settings",
  ATTENDANCE_SETTINGS: "attendance-settings",
} as const;

export const getCachedSriConfig = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const { data } = await supabase.from("sri_configs").select("*").limit(1).maybeSingle();
    return data ?? null;
  },
  ["sri-config"],
  { revalidate: 120, tags: [CACHE_TAGS.SRI_CONFIG] }
);

export const getCachedAccounts = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("accounts")
      .select("code, name, is_movement, type, subtype, parent_code, active")
      .order("code", { ascending: true });
    return data ?? [];
  },
  ["accounts-catalog"],
  { revalidate: 300, tags: [CACHE_TAGS.ACCOUNTS] }
);

export const getCachedExpenseAccountsCatalog = unstable_cache(
  async () => {
    return getExpenseAccountsCatalog();
  },
  ["expense-accounts-catalog"],
  { revalidate: 300, tags: [CACHE_TAGS.ACCOUNTS] }
);

export const getCachedClosures = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const [{ data: monthlyRecords }, { data: annualRecords }] = await Promise.all([
      supabase.from("monthly_closures").select("period").eq("status", "closed"),
      supabase.from("annual_closures").select("year").eq("status", "closed"),
    ]);
    return {
      monthlyClosed: (monthlyRecords ?? []).map((c: any) => String(c.period)),
      annualClosed: (annualRecords ?? []).map((a: any) => Number(a.year)),
    };
  },
  ["closures-status"],
  { revalidate: 120, tags: [CACHE_TAGS.CLOSURES] }
);

export const getCachedActiveBankAccounts = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("bank_accounts")
      .select("id, bank_name, account_number, account_type, initial_balance, is_active, is_caja_general, notes")
      .eq("is_active", true)
      .order("bank_name");
    return data ?? [];
  },
  ["active-bank-accounts"],
  { revalidate: 60, tags: [CACHE_TAGS.BANK_ACCOUNTS] }
);

export const getCachedServices = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("services")
      .select("id, name, description, price, iva_code, category")
      .eq("active", true)
      .order("category")
      .order("name");
    return data ?? [];
  },
  ["active-services"],
  { revalidate: 120, tags: [CACHE_TAGS.SERVICES] }
);

export const getCachedInventoryMeta = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const [categoriesRes, unitsRes] = await Promise.all([
      supabase.from("inventory_categories").select("name, prefix").eq("active", true).order("name"),
      supabase.from("inventory_units").select("name").eq("active", true).order("name"),
    ]);
    return {
      categories: categoriesRes.data ?? [],
      units: (unitsRes.data ?? []).map((u: any) => u.name as string),
    };
  },
  ["inventory-meta"],
  { revalidate: 300, tags: [CACHE_TAGS.INVENTORY_META] }
);

export const getCachedDoorSettings = unstable_cache(
  async (): Promise<DoorSettingsDef> => {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("door_settings")
      .select("*")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const settings: DoorSettingsDef = data
      ? { ...data }
      : {
          device_id: "1002906ff1",
          device_name: "Puerta Principal",
          connection_mode: "webhook",
          webhook_url: null,
          app_id: null,
          app_secret: null,
          email: null,
          password: null,
          region: "us",
          is_enabled: true,
          auto_close_seconds: 3,
        };

    let is_oauth_configured = false;
    if (settings.password && settings.password.startsWith('{"type":"oauth"')) {
      try {
        const parsed = JSON.parse(settings.password);
        if (parsed.at || parsed.accessToken || parsed.access_token) {
          is_oauth_configured = true;
          if (parsed.email && !settings.email) {
            settings.email = parsed.email;
          }
        }
      } catch {}
    }

    settings.is_oauth_configured = is_oauth_configured;
    if (settings.password) {
      settings.password = is_oauth_configured ? "[CONECTADO_VIA_OAUTH]" : "••••••••";
    }

    return settings;
  },
  ["door-settings"],
  { revalidate: 300, tags: [CACHE_TAGS.DOOR_SETTINGS] }
);

export const getCachedAttendanceConfig = unstable_cache(
  async (): Promise<{
    officeSettings: AttendanceOfficeSettings;
    activeShift: AttendanceShift;
  }> => {
    const supabase = createAdminClient();
    const [settingsRes, shiftRes] = await Promise.all([
      supabase
        .from("attendance_office_settings")
        .select("*")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("attendance_shifts")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);

    return {
      officeSettings: settingsRes.data || {
        id: "default",
        office_name: "Sede Principal",
        latitude: -0.1806532,
        longitude: -78.4678382,
        radius_meters: 150,
        require_photo: true,
        require_location: true,
        allow_out_of_bounds: true,
        updated_at: new Date().toISOString(),
      },
      activeShift: shiftRes.data || {
        id: "default",
        name: "Jornada Regular",
        start_time: "08:00:00",
        end_time: "17:00:00",
        grace_minutes: 10,
        is_active: true,
      },
    };
  },
  ["attendance-config"],
  { revalidate: 300, tags: [CACHE_TAGS.ATTENDANCE_SETTINGS] }
);
