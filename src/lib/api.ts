import { AttendanceEvent, Site, Employee, User, SalaryAdvance, PettyCashRecord, RateHistoryRecord } from '../types';

const STORAGE_KEY_EVENTS = 'cnw_attendance_events';
const STORAGE_KEY_ADVANCES = 'cnw_salary_advances';
const STORAGE_KEY_PETTY_CASH = 'cnw_petty_cash_records';
const STORAGE_KEY_RATE_HISTORY = 'cnw_rate_history';
const STORAGE_KEY_GSHEET_WEBHOOK = 'cnw_google_sheet_webhook';
export const DEFAULT_GSHEET_WEBHOOK = 'https://script.google.com/macros/s/AKfycbwIRPDJSyqDH3vHOMgi-EvwxhG54bOuteKmPWFUvKuZ-vs0m_OPES-wT2xkaSVKlWLNhg/exec';

/**
 * Map raw database row (snake_case) or frontend object (camelCase) to AttendanceEvent
 */
export function mapToAttendanceEvent(row: any): AttendanceEvent {
  return {
    id: row.id,
    sessionGroupId: row.sessionGroupId || row.session_group_id,
    employeeId: row.employeeId || row.employee_id,
    siteId: row.siteId || row.site_id,
    eventType: row.eventType || row.event_type,
    deviceTimestamp: row.deviceTimestamp || row.device_timestamp,
    serverTimestamp: row.serverTimestamp || row.server_timestamp,
    isOfflineCreated: Boolean(row.isOfflineCreated || row.is_offline_created),
    syncedAt: row.syncedAt || row.synced_at,
    rawPopulatedTime: row.rawPopulatedTime || row.raw_populated_time,
    effectiveEventTime: row.effectiveEventTime || row.effective_event_time,
    wasTimeAdjusted: Boolean(row.wasTimeAdjusted || row.was_time_adjusted),
    adjustmentReason: row.adjustmentReason || row.adjustment_reason || undefined,
    createdUserId: row.createdUserId || row.created_by_user_id || row.employeeId || 'usr-system',
    createdAt: row.createdAt || row.created_at || new Date().toISOString(),
  };
}

/**
 * Load local attendance events from localStorage
 */
export function getLocalAttendanceEvents(): AttendanceEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EVENTS);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(mapToAttendanceEvent) : [];
  } catch {
    return [];
  }
}

/**
 * Save attendance events to localStorage
 */
export function saveLocalAttendanceEvents(events: AttendanceEvent[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_EVENTS, JSON.stringify(events));
  } catch (err) {
    console.error('Failed to save to localStorage:', err);
  }
}

/**
 * Automatically sync attendance event to Google Sheet via Webhook
 */
export async function syncToGoogleSheet(
  event: AttendanceEvent,
  employeeName?: string,
  siteName?: string,
  dailyRate?: number,
  otRate?: number
): Promise<void> {
  const webhookUrl = localStorage.getItem(STORAGE_KEY_GSHEET_WEBHOOK) || DEFAULT_GSHEET_WEBHOOK;
  if (!webhookUrl) return;

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors', // Standard for Google Apps Script Web Apps
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ATTENDANCE',
        id: event.id,
        employeeName: employeeName || event.employeeName || event.employeeId,
        employeeCode: event.employeeId,
        siteName: siteName || event.siteName || event.siteId,
        eventType: event.eventType,
        effectiveEventTime: event.effectiveEventTime,
        wasTimeAdjusted: event.wasTimeAdjusted,
        adjustmentReason: event.adjustmentReason || '',
        deviceTimestamp: event.deviceTimestamp,
        dailyRate: dailyRate ?? 2000,
        otRate: otRate ?? 300,
      }),
    });
  } catch (err) {
    console.warn('Google Sheet automatic sync error:', err);
  }
}

/**
 * Automatically sync HR Employee Add / Update / Delete to Google Sheet
 * Updates both the "Employees" directory tab and the current month's "YYYY-MM" attendance matrix tab
 */
export async function syncEmployeeToGoogleSheet(
  action: 'ADD_EMPLOYEE' | 'UPDATE_EMPLOYEE' | 'DELETE_EMPLOYEE',
  emp: Employee,
  previousFullName?: string
): Promise<void> {
  const webhookUrl = localStorage.getItem(STORAGE_KEY_GSHEET_WEBHOOK) || DEFAULT_GSHEET_WEBHOOK;
  if (!webhookUrl) return;

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.fullName,
        previousFullName: previousFullName || emp.fullName,
        callingName: emp.callingName,
        username: emp.username || '',
        phone: emp.phone || '',
        designation: emp.designation || 'Site Worker',
        dailyRate: emp.currentDailyRate ?? 2000,
        otRate: emp.currentOtRate ?? 300,
        isActive: emp.isActive,
      }),
    });
  } catch (err) {
    console.warn('Google Sheet employee sync error:', err);
  }
}

/**
 * Fetch attendance events from Cloudflare Worker API (or fallback to local storage)
 */
export async function apiFetchAttendance(): Promise<AttendanceEvent[]> {
  try {
    const res = await fetch('/api/attendance', { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const events = data.map(mapToAttendanceEvent);
        saveLocalAttendanceEvents(events);
        return events;
      }
    }
  } catch {
    // Backend offline / development mode: fallback to local storage
  }
  return getLocalAttendanceEvents();
}

/**
 * Record a new attendance event to Cloudflare Worker D1 and persist locally
 */
export async function apiRecordAttendance(
  event: AttendanceEvent,
  employeeName?: string,
  siteName?: string,
  dailyRate?: number,
  otRate?: number
): Promise<boolean> {
  // 1. Immediately persist locally
  const current = getLocalAttendanceEvents();
  const existingIdx = current.findIndex((e) => e.id === event.id);
  let updated: AttendanceEvent[];
  if (existingIdx >= 0) {
    updated = [...current];
    updated[existingIdx] = event;
  } else {
    updated = [...current, event];
  }
  saveLocalAttendanceEvents(updated);

  // 2. Transmit to Cloudflare Worker API (D1 Database)
  try {
    await fetch('/api/attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: event.id,
        sessionGroupId: event.sessionGroupId,
        employeeId: event.employeeId,
        siteId: event.siteId,
        eventType: event.eventType,
        deviceTimestamp: event.deviceTimestamp,
        isOfflineCreated: event.isOfflineCreated,
        rawPopulatedTime: event.rawPopulatedTime,
        effectiveEventTime: event.effectiveEventTime,
        wasTimeAdjusted: event.wasTimeAdjusted,
        adjustmentReason: event.adjustmentReason,
        createdUserId: event.createdUserId,
      }),
    });
  } catch {
    // Network failure
  }

  // 3. Automatically sync to Google Sheet webhook
  syncToGoogleSheet(event, employeeName, siteName, dailyRate, otRate);

  return true;
}

/**
 * HR Manager: Edit an existing attendance event in D1 + Google Sheets
 */
export async function apiUpdateAttendance(
  event: AttendanceEvent,
  employeeName?: string,
  siteName?: string,
  dailyRate?: number,
  otRate?: number
): Promise<boolean> {
  // 1. Update local cache
  const current = getLocalAttendanceEvents();
  const updated = current.map((e) => (e.id === event.id ? event : e));
  saveLocalAttendanceEvents(updated);

  // 2. Update Cloudflare D1
  try {
    await fetch(`/api/attendance/${encodeURIComponent(event.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: event.eventType,
        siteId: event.siteId,
        effectiveEventTime: event.effectiveEventTime,
        adjustmentReason: event.adjustmentReason || 'Edited by HR Manager',
      }),
    });
  } catch {}

  // 3. Re-sync updated event to Google Sheet
  syncToGoogleSheet(event, employeeName, siteName, dailyRate, otRate);
  return true;
}

/**
 * HR Manager: Delete an attendance event from D1 + clear in Google Sheets
 */
export async function apiDeleteAttendance(
  event: AttendanceEvent,
  employeeName?: string,
  dailyRate?: number,
  otRate?: number
): Promise<boolean> {
  // 1. Remove from local cache
  const current = getLocalAttendanceEvents();
  const updated = current.filter((e) => e.id !== event.id);
  saveLocalAttendanceEvents(updated);

  // 2. Delete from Cloudflare D1
  try {
    await fetch(`/api/attendance/${encodeURIComponent(event.id)}`, {
      method: 'DELETE',
    });
  } catch {}

  // 3. Clear cell in Google Sheet
  const webhookUrl = localStorage.getItem(STORAGE_KEY_GSHEET_WEBHOOK) || DEFAULT_GSHEET_WEBHOOK;
  if (webhookUrl) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'DELETE_ATTENDANCE',
          id: event.id,
          employeeName: employeeName || event.employeeName || event.employeeId,
          eventType: event.eventType,
          effectiveEventTime: event.effectiveEventTime,
          dailyRate: dailyRate ?? 2000,
          otRate: otRate ?? 300,
        }),
      });
    } catch {}
  }

  return true;
}

/**
 * Map raw database row (snake_case) or frontend object to Employee
 */
export function mapToEmployee(row: any): Employee {
  return {
    id: row.id,
    userId: row.userId || row.user_id || '',
    username: row.username || undefined,
    employeeCode: row.employeeCode || row.employee_code || 'CNW-EMP',
    fullName: row.fullName || row.full_name || 'Employee',
    callingName: row.callingName || row.calling_name || (row.fullName || row.full_name || '').split(' ')[0] || 'Employee',
    nicNumber: row.nicNumber || row.nic_number || undefined,
    phone: row.phone || undefined,
    designation: row.designation || 'Site Worker',
    currentDailyRate: Number(row.currentDailyRate ?? row.current_daily_rate ?? 2000),
    currentOtRate: Number(row.currentOtRate ?? row.current_ot_rate ?? 300),
    isActive: Boolean(row.isActive ?? row.is_active ?? true),
  };
}

/**
 * Map raw database row (snake_case) or frontend object to Site
 */
export function mapToSite(row: any): Site {
  return {
    id: row.id,
    siteCode: row.siteCode || row.site_code || 'CNW-S01',
    name: row.name,
    location: row.location,
    address: row.address || undefined,
    contactPerson: row.contactPerson || row.contact_person || undefined,
    contactPhone: row.contactPhone || row.contact_phone || undefined,
    isActive: Boolean(row.isActive ?? row.is_active ?? true),
  };
}

/**
 * Fetch sites from Cloudflare D1
 */
export async function apiFetchSites(): Promise<Site[] | null> {
  try {
    const res = await fetch('/api/sites');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        return data.map(mapToSite);
      }
    }
  } catch {
    // fallback
  }
  return null;
}

/**
 * Fetch employees from Cloudflare D1
 */
export async function apiFetchEmployees(): Promise<Employee[] | null> {
  try {
    const res = await fetch('/api/employees');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        return data.map(mapToEmployee);
      }
    }
  } catch {
    // fallback
  }
  return null;
}

/**
 * HR Manager: Create Employee in Cloudflare D1 + Auto-sync to Google Sheets
 */
export async function apiCreateEmployee(
  emp: Employee,
  password: string
): Promise<{ success: boolean; employee?: Employee; error?: string }> {
  try {
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: emp.id,
        userId: emp.userId,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        callingName: emp.callingName,
        phone: emp.phone,
        designation: emp.designation,
        currentDailyRate: emp.currentDailyRate,
        currentOtRate: emp.currentOtRate,
        username: emp.username,
        password,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data.error || 'Failed to register employee in database.' };
    }
    const createdEmp = data.employee ? mapToEmployee(data.employee) : emp;
    // Automatically update Google Sheets (Employees tab + current YYYY-MM attendance sheet)
    syncEmployeeToGoogleSheet('ADD_EMPLOYEE', createdEmp);
    return { success: true, employee: createdEmp };
  } catch {
    // Offline fallback: still sync to Google Sheet if reachable
    syncEmployeeToGoogleSheet('ADD_EMPLOYEE', emp);
    return { success: true, employee: emp };
  }
}

/**
 * HR Manager: Update Employee in Cloudflare D1 + Auto-sync to Google Sheets
 */
export async function apiUpdateEmployee(
  emp: Employee,
  previousFullName?: string,
  newPassword?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await fetch(`/api/employees/${encodeURIComponent(emp.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        callingName: emp.callingName,
        phone: emp.phone,
        designation: emp.designation,
        currentDailyRate: emp.currentDailyRate,
        currentOtRate: emp.currentOtRate,
        newPassword: newPassword || undefined,
      }),
    });
  } catch {
    // fallback
  }
  syncEmployeeToGoogleSheet('UPDATE_EMPLOYEE', emp, previousFullName);
  return { success: true };
}

/**
 * HR Manager: Deactivate / Delete Employee in Cloudflare D1 + Auto-sync to Google Sheets
 */
export async function apiDeleteEmployee(emp: Employee): Promise<boolean> {
  try {
    await fetch(`/api/employees/${encodeURIComponent(emp.id)}`, {
      method: 'DELETE',
    });
  } catch {
    // fallback
  }
  syncEmployeeToGoogleSheet('DELETE_EMPLOYEE', { ...emp, isActive: false });
  return true;
}

/**
 * HR Manager: Create / Update / Delete Sites in Cloudflare D1
 */
export async function apiCreateSite(site: Site): Promise<boolean> {
  try {
    await fetch('/api/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(site),
    });
  } catch {}
  return true;
}

export async function apiUpdateSite(site: Site): Promise<boolean> {
  try {
    await fetch(`/api/sites/${encodeURIComponent(site.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(site),
    });
  } catch {}
  return true;
}

export async function apiDeleteSite(siteId: string): Promise<boolean> {
  try {
    await fetch(`/api/sites/${encodeURIComponent(siteId)}`, {
      method: 'DELETE',
    });
  } catch {}
  return true;
}

// ============================================================================
// SALARY ADVANCES (Deducted from Employee's Final Monthly Salary)
// ============================================================================

export function mapToSalaryAdvance(row: any): SalaryAdvance {
  return {
    id: row.id,
    employeeId: row.employeeId || row.employee_id,
    employeeName: row.employeeName || row.employee_name || undefined,
    employeeCode: row.employeeCode || row.employee_code || undefined,
    amount: Number(row.amount ?? 0),
    description: row.description || undefined,
    recordedAt: row.recordedAt || row.recorded_at || new Date().toISOString(),
    workMonth: row.workMonth || row.work_month || new Date().toISOString().slice(0, 7),
    createdUserId: row.createdUserId || row.created_by_user_id || '',
    createdAt: row.createdAt || row.created_at || new Date().toISOString(),
  };
}

export function getLocalAdvances(): SalaryAdvance[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ADVANCES);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(mapToSalaryAdvance) : [];
  } catch {
    return [];
  }
}

export function saveLocalAdvances(advances: SalaryAdvance[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_ADVANCES, JSON.stringify(advances));
  } catch {}
}

export async function syncAdvanceToGoogleSheet(advance: SalaryAdvance): Promise<void> {
  const webhookUrl = localStorage.getItem(STORAGE_KEY_GSHEET_WEBHOOK) || DEFAULT_GSHEET_WEBHOOK;
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ADD_ADVANCE',
        id: advance.id,
        employeeId: advance.employeeId,
        employeeName: advance.employeeName || advance.employeeId,
        employeeCode: advance.employeeCode || '',
        amount: advance.amount,
        description: advance.description || '',
        recordedAt: advance.recordedAt,
        workMonth: advance.workMonth,
      }),
    });
  } catch (err) {
    console.warn('Google Sheet advance sync error:', err);
  }
}

export async function apiFetchAdvances(): Promise<SalaryAdvance[]> {
  try {
    const res = await fetch('/api/advances', { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const list = data.map(mapToSalaryAdvance);
        saveLocalAdvances(list);
        return list;
      }
    }
  } catch {}
  return getLocalAdvances();
}

export async function apiRecordAdvance(advance: SalaryAdvance): Promise<boolean> {
  const current = getLocalAdvances();
  const updated = [advance, ...current.filter((a) => a.id !== advance.id)];
  saveLocalAdvances(updated);

  try {
    await fetch('/api/advances', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(advance),
    });
  } catch {}

  syncAdvanceToGoogleSheet(advance);
  return true;
}

// ============================================================================
// PETTY CASH (Company Use — NOT Deducted from Employee Salary)
// ============================================================================

export function mapToPettyCashRecord(row: any): PettyCashRecord {
  return {
    id: row.id,
    employeeId: row.employeeId || row.employee_id,
    employeeName: row.employeeName || row.employee_name || undefined,
    employeeCode: row.employeeCode || row.employee_code || undefined,
    recordType: (row.recordType || row.record_type || 'SPENT').toUpperCase() === 'RECEIVED' ? 'RECEIVED' : 'SPENT',
    amount: Number(row.amount ?? 0),
    description: row.description || '',
    recordedAt: row.recordedAt || row.recorded_at || new Date().toISOString(),
    workMonth: row.workMonth || row.work_month || new Date().toISOString().slice(0, 7),
    createdUserId: row.createdUserId || row.created_by_user_id || '',
    createdAt: row.createdAt || row.created_at || new Date().toISOString(),
  };
}

export function getLocalPettyCash(): PettyCashRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PETTY_CASH);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(mapToPettyCashRecord) : [];
  } catch {
    return [];
  }
}

export function saveLocalPettyCash(records: PettyCashRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_PETTY_CASH, JSON.stringify(records));
  } catch {}
}

export async function syncPettyCashToGoogleSheet(record: PettyCashRecord): Promise<void> {
  const webhookUrl = localStorage.getItem(STORAGE_KEY_GSHEET_WEBHOOK) || DEFAULT_GSHEET_WEBHOOK;
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ADD_PETTY_CASH',
        id: record.id,
        employeeId: record.employeeId,
        employeeName: record.employeeName || record.employeeId,
        employeeCode: record.employeeCode || '',
        recordType: record.recordType,
        amount: record.amount,
        description: record.description,
        recordedAt: record.recordedAt,
        workMonth: record.workMonth,
      }),
    });
  } catch (err) {
    console.warn('Google Sheet petty cash sync error:', err);
  }
}

export async function apiFetchPettyCash(): Promise<PettyCashRecord[]> {
  try {
    const res = await fetch('/api/petty-cash', { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const list = data.map(mapToPettyCashRecord);
        saveLocalPettyCash(list);
        return list;
      }
    }
  } catch {}
  return getLocalPettyCash();
}

export async function apiRecordPettyCash(record: PettyCashRecord): Promise<boolean> {
  const current = getLocalPettyCash();
  const updated = [...current.filter((r) => r.id !== record.id), record];
  saveLocalPettyCash(updated);

  try {
    await fetch('/api/petty-cash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch {}

  syncPettyCashToGoogleSheet(record);
  return true;
}

// ============================================================================
// SALARY & OT RATE HISTORY (Date-Range / Project-Period Rate Schedules)
// ============================================================================

export function mapToRateHistory(row: any): RateHistoryRecord {
  return {
    id: row.id,
    employeeId: row.employeeId || row.employee_id,
    dailyRate: Number(row.dailyRate ?? row.daily_rate ?? 2000),
    otRate: Number(row.otRate ?? row.ot_rate ?? 300),
    effectiveFrom: row.effectiveFrom || row.effective_from,
    effectiveTo: row.effectiveTo ?? row.effective_to ?? null,
    changedByUserId: row.changedByUserId || row.changed_by_user_id || undefined,
    reason: row.reason || undefined,
    createdAt: row.createdAt || row.created_at || new Date().toISOString(),
  };
}

export function getLocalRateHistory(): RateHistoryRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RATE_HISTORY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(mapToRateHistory) : [];
  } catch {
    return [];
  }
}

export function saveLocalRateHistory(records: RateHistoryRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_RATE_HISTORY, JSON.stringify(records));
  } catch {}
}

export async function apiFetchRateHistory(): Promise<RateHistoryRecord[]> {
  try {
    const res = await fetch('/api/rate-history', { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const list = data.map(mapToRateHistory);
        saveLocalRateHistory(list);
        return list;
      }
    }
  } catch {}
  return getLocalRateHistory();
}

export async function apiAddRateHistory(record: RateHistoryRecord): Promise<boolean> {
  const current = getLocalRateHistory();
  const updated = [record, ...current.filter((r) => r.id !== record.id)];
  saveLocalRateHistory(updated);
  try {
    await fetch('/api/rate-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch {}
  return true;
}

export async function apiDeleteRateHistory(rateId: string): Promise<boolean> {
  const current = getLocalRateHistory();
  saveLocalRateHistory(current.filter((r) => r.id !== rateId));
  try {
    await fetch(`/api/rate-history/${encodeURIComponent(rateId)}`, { method: 'DELETE' });
  } catch {}
  return true;
}

/**
 * Authenticate against Cloudflare Worker D1 backend
 */
export async function apiLogin(
  username: string,
  password: string
): Promise<{ user: User; employee: Employee | null } | null> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.user) {
        return {
          user: data.user,
          employee: data.employee ? mapToEmployee(data.employee) : null,
        };
      }
    }
  } catch {
    // fallback
  }
  return null;
}
