"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { getMyAttendanceTodayAction } from "@/app/(admin)/erp/asistencia/actions";
import type { AttendanceOfficeSettings, AttendancePunch } from "@/lib/attendance";
import type { DoorSettingsDef } from "@/lib/ewelink";

const DEFAULT_OFFICE_SETTINGS: AttendanceOfficeSettings = {
  id: "default",
  office_name: "Sede Principal",
  latitude: -0.1806532,
  longitude: -78.4678382,
  radius_meters: 150,
  require_photo: true,
  require_location: true,
  allow_out_of_bounds: true,
  updated_at: new Date().toISOString(),
};

interface ErpHeaderStateContextValue {
  doorSettings: DoorSettingsDef | null;
  setDoorSettings: (s: DoorSettingsDef) => void;
  canEditDoor: boolean;
  attendanceLoading: boolean;
  punches: AttendancePunch[];
  officeSettings: AttendanceOfficeSettings;
  appendPunch: (punch: AttendancePunch) => void;
}

const ErpHeaderStateContext = createContext<ErpHeaderStateContextValue | null>(null);

export function useErpHeaderState() {
  return useContext(ErpHeaderStateContext);
}

interface ProviderProps {
  children: React.ReactNode;
  initialDoorSettings: DoorSettingsDef | null;
  canEditDoor: boolean;
  canPunchAttendance: boolean;
}

export function ErpHeaderStateProvider({
  children,
  initialDoorSettings,
  canEditDoor,
  canPunchAttendance,
}: ProviderProps) {
  const [doorSettings, setDoorSettings] = useState<DoorSettingsDef | null>(initialDoorSettings);
  const [attendanceLoading, setAttendanceLoading] = useState<boolean>(canPunchAttendance);
  const [punches, setPunches] = useState<AttendancePunch[]>([]);
  const [officeSettings, setOfficeSettings] = useState<AttendanceOfficeSettings>(
    DEFAULT_OFFICE_SETTINGS
  );

  useEffect(() => {
    setDoorSettings(initialDoorSettings);
  }, [initialDoorSettings]);

  useEffect(() => {
    if (!canPunchAttendance) {
      setAttendanceLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await getMyAttendanceTodayAction();
        if (cancelled) return;
        if (res.success) {
          setPunches(res.punches || []);
          if (res.officeSettings) {
            setOfficeSettings(res.officeSettings);
          }
        }
      } catch (e) {
        console.warn("No se pudo cargar estado de asistencia:", e);
      } finally {
        if (!cancelled) setAttendanceLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canPunchAttendance]);

  const appendPunch = useCallback((newPunch: AttendancePunch) => {
    setPunches((prev) => [...prev, newPunch]);
  }, []);

  return (
    <ErpHeaderStateContext.Provider
      value={{
        doorSettings,
        setDoorSettings,
        canEditDoor,
        attendanceLoading,
        punches,
        officeSettings,
        appendPunch,
      }}
    >
      {children}
    </ErpHeaderStateContext.Provider>
  );
}
