import React, { useState, useEffect, useRef } from 'react';
import { UserRole, Employee, Site, AttendanceEvent, SalaryAdvance, PettyCashRecord, RateHistoryRecord } from '../types';
import { calculateDailyPayroll, round2, getEffectiveRatesForDate } from '../lib/payroll';
import { downloadPettyCashPDF } from '../lib/pdf-export';
import { ArchitecturalBackground } from './ArchitecturalBackground';
import { ToastStack, NotificationBell, AppNotification, sendDeviceNotification } from './NotificationCenter';
import {
  Users,
  Building2,
  ShieldCheck,
  CheckCircle,
  XCircle,
  FileSpreadsheet,
  Clock,
  Send,
  AlertTriangle,
  Plus,
  Trash2,
  ExternalLink,
  Edit,
  Download,
  KeyRound,
  Wallet,
  FileText,
  Calendar,
} from 'lucide-react';

interface ManagementDashboardProps {
  currentRole: UserRole;
  employees: Employee[];
  sites: Site[];
  attendanceEvents: AttendanceEvent[];
  advances: SalaryAdvance[];
  pettyCashRecords: PettyCashRecord[];
  rateHistory?: RateHistoryRecord[];
  onAddRateHistory?: (record: RateHistoryRecord) => Promise<void>;
  onDeleteRateHistory?: (rateId: string) => Promise<void>;
  onAddEmployee?: (emp: Employee, password: string) => Promise<{ success: boolean; error?: string }>;
  onUpdateEmployee?: (emp: Employee, previousFullName?: string, newPassword?: string) => Promise<{ success: boolean; error?: string }>;
  onDeleteEmployee?: (empId: string) => void;
  onAddSite?: (site: Site) => void;
  onUpdateSite?: (site: Site) => void;
  onDeleteSite?: (siteId: string) => void;
  onAddAttendanceEvent?: (event: AttendanceEvent) => Promise<void>;
  onUpdateAttendanceEvent?: (event: AttendanceEvent) => Promise<void>;
  onDeleteAttendanceEvent?: (eventId: string) => Promise<void>;
  onAddAdvance?: (advance: SalaryAdvance) => Promise<void>;
  onChangePassword?: () => void;
  onLogout?: () => void;
}

export const ManagementDashboard: React.FC<ManagementDashboardProps> = ({
  currentRole,
  employees,
  sites,
  attendanceEvents,
  advances,
  pettyCashRecords,
  rateHistory = [],
  onAddRateHistory,
  onDeleteRateHistory,
  onAddEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  onAddSite,
  onUpdateSite,
  onDeleteSite,
  onAddAttendanceEvent,
  onUpdateAttendanceEvent,
  onDeleteAttendanceEvent,
  onAddAdvance,
  onChangePassword,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'employees' | 'payroll' | 'cash' | 'audit'>('overview');
  const [selectedCashMonth, setSelectedCashMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
  });

  // CEO Live Site Workforce Filter
  const [ceoSelectedSiteId, setCeoSelectedSiteId] = useState<string>('ALL');

  // HR & CEO Per-Employee Salary + Advances Summary Filter
  const [salarySummarySearch, setSalarySummarySearch] = useState<string>('');
  const [salarySummaryMonth, setSalarySummaryMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
  });

  // HR & CEO Record Advance / Early Salary Payment Modal State
  const [advModalEmp, setAdvModalEmp] = useState<Employee | null>(null);
  const [mgmtAdvAmount, setMgmtAdvAmount] = useState<string>('');
  const [mgmtAdvDesc, setMgmtAdvDesc] = useState<string>('');
  const [mgmtAdvSaving, setMgmtAdvSaving] = useState<boolean>(false);
  const [mgmtAdvError, setMgmtAdvError] = useState<string | null>(null);

  // Activity Notification System (Toasts + Notification Bell Inbox for HR/CEO)
  const [mgmtToasts, setMgmtToasts] = useState<AppNotification[]>([]);
  const [mgmtSessionNotifs, setMgmtSessionNotifs] = useState<AppNotification[]>([]);
  const mgmtSeenKey = `cnw_mgmt_seen_notifs_${currentRole}`;
  const [mgmtSeenIds, setMgmtSeenIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(mgmtSeenKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const dismissMgmtToast = (id: string) => {
    setMgmtToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const pushMgmtNotification = (
    title: string,
    message: string,
    type: 'success' | 'warning' | 'info' = 'success'
  ) => {
    const id = `mgmt-notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const notif: AppNotification = {
      id,
      title,
      message,
      type,
      timestamp: new Date().toISOString(),
      read: true,
    };
    setMgmtToasts((prev) => [notif, ...prev].slice(0, 4));
    setMgmtSessionNotifs((prev) => [notif, ...prev].slice(0, 20));
    void sendDeviceNotification(title, message, id);
    window.setTimeout(() => {
      setMgmtToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  };

  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const formatSLDateTime = (iso: string) => {
    const sl = new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000);
    const dd = sl.getUTCDate().toString().padStart(2, '0');
    const mm = (sl.getUTCMonth() + 1).toString().padStart(2, '0');
    const yy = sl.getUTCFullYear().toString().slice(-2);
    const hh = sl.getUTCHours().toString().padStart(2, '0');
    const mi = sl.getUTCMinutes().toString().padStart(2, '0');
    return { dateStr: `${dd}/${mm}/${yy}`, timeStr: `${hh}:${mi}` };
  };
  const getRecent24hAdvances = (employeeId: string) => {
    const nowMs = Date.now();
    return advances
      .filter((a) => {
        if (a.employeeId !== employeeId) return false;
        const ts = new Date(a.recordedAt || a.createdAt || 0).getTime();
        return !Number.isNaN(ts) && nowMs - ts <= ONE_DAY_MS;
      })
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  };

  // Recent 24h activity feed for Management Notification Bell (Advances + Petty Cash)
  const recentActivityNotifs: AppNotification[] = (() => {
    const nowMs = Date.now();
    const items: AppNotification[] = [];
    advances.forEach((a) => {
      const ts = new Date(a.recordedAt || a.createdAt || 0).getTime();
      if (Number.isNaN(ts) || nowMs - ts > ONE_DAY_MS) return;
      const { dateStr, timeStr } = formatSLDateTime(a.recordedAt);
      const actor =
        a.createdUserId === 'usr-hr-001'
          ? 'HR Manager'
          : a.createdUserId === 'usr-ceo-001'
          ? 'CEO'
          : a.employeeName;
      const id = `act-adv-${a.id}`;
      items.push({
        id,
        title: `Salary Advance — ${a.employeeName}`,
        message: `${actor} recorded Rs. ${a.amount.toLocaleString()} advance on ${dateStr} at ${timeStr}.`,
        type: 'warning',
        timestamp: a.recordedAt,
        read: mgmtSeenIds.includes(id),
      });
    });
    pettyCashRecords.forEach((p) => {
      const ts = new Date(p.recordedAt || p.createdAt || 0).getTime();
      if (Number.isNaN(ts) || nowMs - ts > ONE_DAY_MS) return;
      const { dateStr, timeStr } = formatSLDateTime(p.recordedAt);
      const id = `act-pc-${p.id}`;
      items.push({
        id,
        title: `Petty Cash (${p.recordType}) — ${p.employeeName}`,
        message: `${p.employeeName} recorded ${p.recordType.toLowerCase()} Rs. ${p.amount.toLocaleString()} (${p.description}) on ${dateStr} at ${timeStr}.`,
        type: 'info',
        timestamp: p.recordedAt,
        read: mgmtSeenIds.includes(id),
      });
    });
    return [...mgmtSessionNotifs, ...items].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  })();

  const mgmtUnreadCount = recentActivityNotifs.filter((n) => !n.read).length;
  const knownMgmtActivityIdsRef = useRef<Set<string> | null>(null);

  // Fire real-time toast + phone notification when a NEW advance or petty cash record arrives via live sync
  useEffect(() => {
    const incomingIds = recentActivityNotifs.map((n) => n.id);
    if (knownMgmtActivityIdsRef.current === null) {
      knownMgmtActivityIdsRef.current = new Set(incomingIds);
      return;
    }
    for (const n of recentActivityNotifs) {
      if (!knownMgmtActivityIdsRef.current.has(n.id)) {
        knownMgmtActivityIdsRef.current.add(n.id);
        if (!n.read) {
          setMgmtToasts((prev) => [n, ...prev].slice(0, 4));
          void sendDeviceNotification(n.title, n.message, n.id);
          window.setTimeout(() => {
            setMgmtToasts((prev) => prev.filter((t) => t.id !== n.id));
          }, 7000);
        }
      }
    }
  }, [advances, pettyCashRecords]);

  const handleMarkAllMgmtRead = () => {
    const allIds = Array.from(new Set([...mgmtSeenIds, ...recentActivityNotifs.map((n) => n.id)]));
    setMgmtSeenIds(allIds);
    try {
      localStorage.setItem(mgmtSeenKey, JSON.stringify(allIds));
    } catch {
      // ignore storage errors
    }
  };

  // HR & CEO Date-Range / Project-Period Rate Schedule Modal State
  const [rateModalEmp, setRateModalEmp] = useState<Employee | null>(null);
  const [rateForm, setRateForm] = useState({
    dailyRate: 2000,
    otRate: 300,
    startMode: 'month' as 'month' | 'date',
    startMonth: `${new Date().getFullYear()}-${(new Date().getMonth() + 1).toString().padStart(2, '0')}`,
    startDate: new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0],
    stopMode: 'onward' as 'onward' | 'month' | 'date',
    stopMonth: `${new Date().getFullYear()}-${(new Date().getMonth() + 1).toString().padStart(2, '0')}`,
    stopDate: new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0],
    reason: '',
  });
  const [rateSaving, setRateSaving] = useState<boolean>(false);
  const [rateError, setRateError] = useState<string | null>(null);

  const getLastDayOfMonth = (yyyyMm: string): string => {
    const [y, m] = yyyyMm.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return `${yyyyMm}-${lastDay.toString().padStart(2, '0')}`;
  };

  // HR Attendance Search, Filter, Edit & Manual Add State
  const [attSearchQuery, setAttSearchQuery] = useState<string>('');
  const [attFilterMonth, setAttFilterMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
  });
  const [editingAtt, setEditingAtt] = useState<AttendanceEvent | null>(null);
  const [attForm, setAttForm] = useState({
    eventType: 'OFF' as 'START' | 'MOVE' | 'OFF',
    siteId: '',
    date: '',
    time: '',
    reason: 'Corrected by HR Manager',
  });
  const [addingAttOpen, setAddingAttOpen] = useState<boolean>(false);
  const [newAttForm, setNewAttForm] = useState({
    employeeId: '',
    eventType: 'OFF' as 'START' | 'MOVE' | 'OFF',
    siteId: '',
    date: '',
    time: '17:00',
    reason: 'Employee forgot to tap OFF — recorded by HR',
  });

  const toSLDateAndTime = (iso: string) => {
    const d = new Date(iso);
    const sl = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return {
      date: sl.toISOString().split('T')[0],
      time: `${sl.getUTCHours().toString().padStart(2, '0')}:${sl.getUTCMinutes().toString().padStart(2, '0')}`,
    };
  };
  const [payrollStatus, setPayrollStatus] = useState<'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'>('DRAFT');
  const [rejectReason, setRejectReason] = useState<string>('');
  const [showRejectBox, setShowRejectBox] = useState<boolean>(false);

  // Employee Modal
  const [empModalOpen, setEmpModalOpen] = useState<boolean>(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [empFormError, setEmpFormError] = useState<string | null>(null);
  const [empSaving, setEmpSaving] = useState<boolean>(false);
  const [empForm, setEmpForm] = useState({
    code: '',
    fullName: '',
    callingName: '',
    phone: '',
    designation: 'Site Worker',
    dailyRate: 2000,
    otRate: 300,
    username: '',
    password: '',
  });

  // Site Modal
  const [siteModalOpen, setSiteModalOpen] = useState<boolean>(false);
  const [editingSite, setEditingSite] = useState<Site | null>(null);
  const [siteForm, setSiteForm] = useState({
    siteCode: '',
    name: '',
    location: '',
    address: '',
  });

  // Group events by sessionGroupId to calculate daily payroll
  const sessionGroups: { [groupId: string]: AttendanceEvent[] } = {};
  attendanceEvents.forEach((evt) => {
    if (!sessionGroups[evt.sessionGroupId]) {
      sessionGroups[evt.sessionGroupId] = [];
    }
    sessionGroups[evt.sessionGroupId].push(evt);
  });

  const dailyPayrolls = Object.entries(sessionGroups).map(([groupId, eventsList]) => {
    const sorted = [...eventsList].sort(
      (a, b) => new Date(a.effectiveEventTime).getTime() - new Date(b.effectiveEventTime).getTime()
    );
    const startEvt = sorted.find((e) => e.eventType === 'START');
    const offEvt = sorted.find((e) => e.eventType === 'OFF');
    const emp = employees.find((e) => e.id === startEvt?.employeeId) || employees[0];

    if (!startEvt || !offEvt) {
      return {
        sessionGroupId: groupId,
        employee: emp,
        isMissingOff: !offEvt,
        startEvt,
        offEvt,
        calc: null,
      };
    }

    try {
      const slWorkDate = toSLDateAndTime(startEvt.effectiveEventTime).date;
      const effectiveRates = getEffectiveRatesForDate(emp, slWorkDate, rateHistory);
      const calc = calculateDailyPayroll({
        sessionGroupId: groupId,
        employeeId: emp.id,
        workDate: slWorkDate,
        startTime: startEvt.effectiveEventTime,
        offTime: offEvt.effectiveEventTime,
        dailyRate: effectiveRates.dailyRate,
        otRate: effectiveRates.otRate,
        unpaidBreakHours: 1.0,
      });
      return {
        sessionGroupId: groupId,
        employee: emp,
        isMissingOff: false,
        startEvt,
        offEvt,
        calc,
      };
    } catch {
      return {
        sessionGroupId: groupId,
        employee: emp,
        isMissingOff: false,
        startEvt,
        offEvt,
        calc: null,
      };
    }
  });

  const totalPayable = round2(dailyPayrolls.reduce((sum, item) => sum + (item.calc?.netDailyPay || 0), 0));
  const totalOTHours = round2(dailyPayrolls.reduce((sum, item) => sum + (item.calc?.overtimeHours || 0), 0));
  const totalDeductions = round2(dailyPayrolls.reduce((sum, item) => sum + (item.calc?.shortageDeduction || 0), 0));
  const totalAdvancesAll = round2(advances.reduce((sum, a) => sum + (a.amount || 0), 0));
  const finalNetPayable = round2(Math.max(0, totalPayable - totalAdvancesAll));

  // Employee Form submit (HR Manager Only -> D1 + Google Sheets)
  const handleSaveEmployee = async () => {
    setEmpFormError(null);
    if (!empForm.fullName.trim() || !empForm.callingName.trim()) {
      setEmpFormError('Full Name and Calling Name are required.');
      return;
    }

    if (!editingEmp) {
      if (!empForm.username.trim()) {
        setEmpFormError('Please assign a login username for this employee.');
        return;
      }
      if (!empForm.password.trim() || empForm.password.trim().length < 3) {
        setEmpFormError('Please assign a password (at least 3 characters, e.g. 1234).');
        return;
      }
    }

    setEmpSaving(true);
    try {
      if (editingEmp && onUpdateEmployee) {
        const res = await onUpdateEmployee(
          {
            ...editingEmp,
            employeeCode: empForm.code.trim() || editingEmp.employeeCode,
            fullName: empForm.fullName.trim(),
            callingName: empForm.callingName.trim(),
            phone: empForm.phone.trim() || undefined,
            designation: empForm.designation.trim() || 'Site Worker',
            currentDailyRate: Number(empForm.dailyRate),
            currentOtRate: Number(empForm.otRate),
          },
          editingEmp.fullName,
          empForm.password.trim() || undefined
        );
        if (!res.success) {
          setEmpFormError(res.error || 'Failed to update employee.');
          return;
        }
      } else if (onAddEmployee) {
        const ts = Date.now();
        const newEmp: Employee = {
          id: `emp-${ts}`,
          userId: `usr-emp-${ts}`,
          username: empForm.username.trim().toLowerCase(),
          employeeCode: empForm.code.trim() || `CNW-E0${employees.length + 1}`,
          fullName: empForm.fullName.trim(),
          callingName: empForm.callingName.trim(),
          phone: empForm.phone.trim() || undefined,
          designation: empForm.designation.trim() || 'Site Worker',
          currentDailyRate: Number(empForm.dailyRate),
          currentOtRate: Number(empForm.otRate),
          isActive: true,
        };
        const res = await onAddEmployee(newEmp, empForm.password.trim());
        if (!res.success) {
          setEmpFormError(res.error || 'Failed to register employee.');
          return;
        }
      }
      setEmpModalOpen(false);
      setEditingEmp(null);
      setEmpFormError(null);
    } finally {
      setEmpSaving(false);
    }
  };

  // Site Form submit
  const handleSaveSite = () => {
    if (!siteForm.name || !siteForm.location) return;
    if (editingSite && onUpdateSite) {
      onUpdateSite({
        ...editingSite,
        name: siteForm.name,
        location: siteForm.location,
        address: siteForm.address,
      });
    } else if (onAddSite) {
      const newSite: Site = {
        id: `site-${Date.now()}`,
        siteCode: siteForm.siteCode || `CNW-S0${sites.length + 1}`,
        name: siteForm.name,
        location: siteForm.location,
        address: siteForm.address,
        isActive: true,
      };
      onAddSite(newSite);
    }
    setSiteModalOpen(false);
    setEditingSite(null);
  };

  // Export CSV
  const handleExportCSV = () => {
    const headers = ['Employee', 'Site', 'Date', 'Start Time', 'OFF Time', 'Elapsed (h)', 'Paid (h)', 'OT (h)', 'Net Pay (LKR)'];
    const rows = dailyPayrolls.map((row) => [
      row.employee?.callingName || '',
      sites.find((s) => s.id === row.startEvt?.siteId)?.name || '',
      row.calc?.workDate || '',
      row.startEvt?.effectiveEventTime || '',
      row.offEvt?.effectiveEventTime || '',
      row.calc?.elapsedHours ?? '',
      row.calc?.paidHours ?? '',
      row.calc?.overtimeHours ?? '',
      row.calc?.netDailyPay ?? '',
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CNW_Payroll_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // State for Individual Employee Monthly CSV Download
  const [selectedEmpForReport, setSelectedEmpForReport] = useState<string>(employees[0]?.id || '');
  const [selectedMonthForReport, setSelectedMonthForReport] = useState<string>(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = (now.getMonth() + 1).toString().padStart(2, '0');
    return `${y}-${m}`;
  });

  const handleDownloadSingleEmployeeReport = () => {
    const emp = employees.find((e) => e.id === selectedEmpForReport) || employees[0];
    if (!emp) return;

    // Filter events for this employee in the selected month
    const empEvents = attendanceEvents.filter(
      (e) => e.employeeId === emp.id && e.effectiveEventTime.startsWith(selectedMonthForReport)
    );

    // Group by sessionGroupId
    const groups: { [id: string]: AttendanceEvent[] } = {};
    empEvents.forEach((e) => {
      if (!groups[e.sessionGroupId]) groups[e.sessionGroupId] = [];
      groups[e.sessionGroupId].push(e);
    });

    const rowsData: any[] = [];
    let totPaid = 0;
    let totOT = 0;
    let totShortage = 0;
    let totPay = 0;

    Object.entries(groups).forEach(([groupId, evts]) => {
      const sorted = [...evts].sort(
        (a, b) => new Date(a.effectiveEventTime).getTime() - new Date(b.effectiveEventTime).getTime()
      );
      const startEvt = sorted.find((e) => e.eventType === 'START');
      const offEvt = sorted.find((e) => e.eventType === 'OFF');
      if (!startEvt) return;

      const site = sites.find((s) => s.id === startEvt.siteId);
      const dateStr = startEvt.effectiveEventTime.split('T')[0];
      const dayName = new Date(dateStr).toLocaleDateString('en-US', { weekday: 'short' });
      const startTimeStr = new Date(startEvt.effectiveEventTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const offTimeStr = offEvt
        ? new Date(offEvt.effectiveEventTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : 'Missing OFF';

      let calc: any = null;
      if (offEvt) {
        try {
          const slWorkDate = toSLDateAndTime(startEvt.effectiveEventTime).date;
          const effRates = getEffectiveRatesForDate(emp, slWorkDate, rateHistory);
          calc = calculateDailyPayroll({
            sessionGroupId: groupId,
            employeeId: emp.id,
            workDate: slWorkDate,
            startTime: startEvt.effectiveEventTime,
            offTime: offEvt.effectiveEventTime,
            dailyRate: effRates.dailyRate,
            otRate: effRates.otRate,
            unpaidBreakHours: 1.0,
          });
          totPaid += calc.paidHours;
          totOT += calc.overtimeHours;
          totShortage += calc.shortageHours;
          totPay += calc.netDailyPay;
        } catch {}
      }

      rowsData.push([
        dateStr,
        dayName,
        `"${site?.name || ''}"`,
        startTimeStr,
        offTimeStr,
        calc?.elapsedHours ?? '-',
        calc?.unpaidBreakHours ?? '-',
        calc?.paidHours ?? '-',
        calc?.regularHours ?? '-',
        calc?.overtimeHours ?? 0,
        calc?.shortageHours ?? 0,
        calc?.netDailyPay ?? '-',
        offEvt ? (calc?.overtimeHours > 0 ? 'Overtime Shift' : 'Standard Shift') : 'Incomplete (Missing OFF)',
      ]);
    });

    // Sum employee salary advances for the selected billing month
    const empMonthAdvances = advances
      .filter((a) => a.employeeId === emp.id && (a.workMonth || a.recordedAt.slice(0, 7)) === selectedMonthForReport)
      .reduce((s, a) => s + a.amount, 0);
    const empFinalNetSalary = Math.max(0, totPay - empMonthAdvances);

    // Build structured individual CSV
    const csvLines = [
      `"CNW ENGINEERING (PVT) LTD — INDIVIDUAL ATTENDANCE & PAYROLL REPORT"`,
      `"Employee: ${emp.fullName} (${emp.employeeCode})"`,
      `"Calling Name: ${emp.callingName}"`,
      `"Designation: ${emp.designation}"`,
      `"Daily Salary Rate: LKR ${emp.currentDailyRate.toFixed(2)}"`,
      `"Overtime (OT) Rate: LKR ${emp.currentOtRate.toFixed(2)} / hour"`,
      `"Billing Period: ${selectedMonthForReport}"`,
      `""`,
      `"Date","Day","Site Name","START Time","OFF Time","Elapsed Hours","Unpaid Break (h)","Paid Hours","Regular Hours","OT Hours","Shortage Hours","Daily Payable (LKR)","Shift Status"`,
      ...rowsData.map((r) => r.join(',')),
      `""`,
      `"MONTHLY TOTALS SUMMARY:"`,
      `"Total Days Worked",${rowsData.length}`,
      `"Total Paid Hours",${totPaid.toFixed(2)}`,
      `"Total Overtime (OT) Hours",${totOT.toFixed(2)}`,
      `"Total Shortage Hours",${totShortage.toFixed(2)}`,
      `"GROSS SALARY PAYABLE (LKR)",${totPay.toFixed(2)}`,
      `"LESS: SALARY ADVANCES (LKR)",-${empMonthAdvances.toFixed(2)}`,
      `"FINAL NET PAYABLE SALARY (LKR)",${empFinalNetSalary.toFixed(2)}`,
    ];

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `CNW_Attendance_${emp.employeeCode}_${selectedMonthForReport}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const isExecTheme = currentRole === 'HR_MANAGER' || currentRole === 'CEO';
  const headerCardClass = isExecTheme
    ? 'cnw-glass-header'
    : 'bg-white border border-slate-200 shadow-sm';
  const statCardClass = isExecTheme
    ? 'cnw-glass-stat'
    : 'bg-white border border-slate-200 shadow-sm';
  const panelCardClass = isExecTheme
    ? 'cnw-glass-panel'
    : 'bg-white border border-slate-200 shadow-sm';
  const tabBarClass = isExecTheme
    ? 'cnw-glass-tabs'
    : 'bg-slate-100 border border-slate-200';

  return (
    <div className={`relative flex-1 ${isExecTheme ? 'cnw-exec-bg' : 'bg-slate-50'} p-4 md:p-8 overflow-y-auto overflow-x-hidden`}>
      <ToastStack toasts={mgmtToasts} onDismiss={dismissMgmtToast} />
      {/* Lightweight Pure-White Architectural Motion Background (HR Manager & CEO Only) */}
      {isExecTheme && <ArchitecturalBackground />}

      <div className="relative z-10 max-w-6xl mx-auto space-y-6">
        {/* Header Title */}
        <div className={`flex flex-col md:flex-row justify-between items-start md:items-center gap-4 p-6 rounded-2xl ${headerCardClass}`}>
          <div className="flex items-center gap-4">
            {/* Official Logo in crisp white background */}
            <div className="w-14 h-14 rounded-2xl bg-white p-1.5 flex items-center justify-center shadow-md overflow-hidden border border-slate-200 shrink-0">
              <img src="/cnw-logo.jpg" alt="CNW Logo" className="w-full h-full object-contain" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 bg-[#02353C] text-[#C1F6ED] rounded-full text-xs font-bold tracking-wide">
                  {currentRole} PORTAL
                </span>
                <span className="text-xs text-slate-500 font-medium">Asia/Colombo (UTC+05:30)</span>
              </div>
              <h1 className="text-2xl font-black text-[#02353C] mt-0.5">CNW Workforce Management</h1>
              <p className="text-xs text-slate-500">
                {currentRole === 'CEO' && 'Executive overview & payroll approval for Mr. Jayantha Weerathunga'}
                {currentRole === 'HR_MANAGER' && 'Workforce records, site management, attendance tracking & payroll'}
                {currentRole === 'SYSTEM_ADMIN' && 'System configuration, account provisioning & device audit'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto justify-between md:justify-end">
            {/* Quick tab switcher */}
            <div className={`flex flex-wrap gap-1.5 p-1.5 rounded-xl ${tabBarClass}`}>
              <button
                onClick={() => setActiveTab('overview')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'overview' ? 'bg-white text-[#02353C] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Overview
              </button>
              {isExecTheme && (
                <button
                  onClick={() => setActiveTab('audit')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeTab === 'audit' ? 'bg-white text-[#02353C] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Attendance Audit
                </button>
              )}
              <button
                onClick={() => setActiveTab('employees')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'employees' ? 'bg-white text-[#02353C] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Employees & Sites
              </button>
              {currentRole !== 'SYSTEM_ADMIN' && (
                <>
                  <button
                    onClick={() => setActiveTab('payroll')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      activeTab === 'payroll' ? 'bg-white text-[#02353C] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Payroll & Approvals
                  </button>
                  <button
                    onClick={() => setActiveTab('cash')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                      activeTab === 'cash' ? 'bg-white text-[#02353C] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5 text-[#2EAF7D]" />
                    <span>Advances & Petty Cash</span>
                  </button>
                </>
              )}
            </div>

            <NotificationBell
              notifications={recentActivityNotifs}
              unreadCount={mgmtUnreadCount}
              onMarkAllRead={handleMarkAllMgmtRead}
              buttonClassName="p-2 rounded-xl bg-slate-100 hover:bg-[#02353C]/10 text-slate-700 hover:text-[#02353C] border border-slate-200 transition-colors"
              pushSubscriber={{
                userId:
                  currentRole === 'CEO'
                    ? 'usr-ceo-001'
                    : currentRole === 'HR_MANAGER'
                    ? 'usr-hr-001'
                    : 'usr-admin-001',
                role: currentRole,
              }}
            />

            {onChangePassword && (
              <button
                onClick={onChangePassword}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-[#02353C]/10 text-slate-700 hover:text-[#02353C] font-bold text-xs rounded-xl border border-slate-200 transition-colors"
                title="Change Account Password"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#02353C]" />
                <span className="hidden sm:inline">Password</span>
              </button>
            )}

            {onLogout && (
              <button
                onClick={onLogout}
                className="px-3 py-2 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 font-bold text-xs rounded-xl border border-slate-200 transition-colors"
                title="Sign out"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className={`p-5 rounded-2xl flex items-center justify-between ${statCardClass}`}>
            <div>
              <p className="text-xs font-semibold text-slate-500">Active Workforce</p>
              <h3 className="text-2xl font-black text-[#02353C] mt-1">{employees.length}</h3>
              <p className="text-[11px] text-emerald-600 font-medium">100% Registered</p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-[#2EAF7D] flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
          </div>

          <div className={`p-5 rounded-2xl flex items-center justify-between ${statCardClass}`}>
            <div>
              <p className="text-xs font-semibold text-slate-500">Construction Sites</p>
              <h3 className="text-2xl font-black text-[#02353C] mt-1">{sites.length}</h3>
              <p className="text-[11px] text-slate-500 font-medium">Active locations</p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Building2 className="w-6 h-6" />
            </div>
          </div>

          {currentRole !== 'SYSTEM_ADMIN' ? (
            <>
              <div className={`p-5 rounded-2xl flex items-center justify-between ${statCardClass}`}>
                <div>
                  <p className="text-xs font-semibold text-slate-500">Total OT Recorded</p>
                  <h3 className="text-2xl font-black text-[#02353C] mt-1">{Number(totalOTHours.toFixed(2))} hrs</h3>
                  <p className="text-[11px] text-amber-600 font-medium">All hours past 5:00 PM</p>
                </div>
                <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Clock className="w-6 h-6" />
                </div>
              </div>

              <div className={`p-5 rounded-2xl flex items-center justify-between ${statCardClass}`}>
                <div>
                  <p className="text-xs font-semibold text-slate-500">Final Net Payable</p>
                  <h3 className="text-2xl font-black text-emerald-700 mt-1">Rs. {finalNetPayable.toLocaleString()}</h3>
                  <p className="text-[11px] text-amber-700 font-medium">
                    Advances: -Rs. {totalAdvancesAll.toLocaleString()} &bull; Shortage: Rs. {totalDeductions.toLocaleString()}
                  </p>
                </div>
                <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-black text-base">
                  Rs.
                </div>
              </div>
            </>
          ) : (
            <div className="sm:col-span-2 bg-slate-100 p-5 rounded-2xl border border-slate-200 flex items-center gap-3 text-slate-600 text-xs">
              <ShieldCheck className="w-5 h-5 text-slate-500 shrink-0" />
              <span>
                <strong>Salary Data Restricted:</strong> System Administrator account does not have access to salary & payroll details by policy.
              </span>
            </div>
          )}
        </div>

        {/* Tab: Executive Welcome Home Page (HR Manager & CEO Only) */}
        {isExecTheme && activeTab === 'overview' && (
          <div className={`rounded-3xl p-8 md:p-12 text-center space-y-5 mt-4 ${panelCardClass}`}>
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#E8F8FA] border border-[#00A6B5]/30 text-[#006D77] text-xs font-bold tracking-wide">
              <span className="w-2 h-2 rounded-full bg-[#00A6B5]" />
              <span>
                {new Date().toLocaleDateString('en-LK', {
                  timeZone: 'Asia/Colombo',
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </span>
            </div>

            <div className="space-y-2 max-w-2xl mx-auto">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#007F9E]">
                Welcome Back
              </p>
              <h2 className="text-3xl md:text-4xl font-black text-[#003B46] tracking-tight">
                {currentRole === 'CEO' ? 'Mr. Jayantha Weerathunga' : 'CNW HR Manager'}
              </h2>
              <p className="text-sm font-semibold text-[#006D77]">
                {currentRole === 'CEO'
                  ? 'Chief Executive Officer • CNW Engineering (Pvt) Ltd'
                  : 'Human Resources & Workforce Management • CNW Engineering (Pvt) Ltd'}
              </p>
            </div>

            <p className="text-xs md:text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
              {currentRole === 'CEO'
                ? 'Monitor live construction site attendance, review monthly payroll approvals, and track company petty cash from one unified executive workspace.'
                : 'Manage employees, construction sites, real-time attendance audits, monthly payroll calculations, and petty cash records across all CNW sites.'}
            </p>
          </div>
        )}

        {/* Tab: Real-Time Attendance Audit (Dedicated tab for HR & CEO; Overview for System Admin) */}
        {((isExecTheme && activeTab === 'audit') || (!isExecTheme && activeTab === 'overview')) && (() => {
          const filteredAttendance = [...attendanceEvents]
            .sort((a, b) => new Date(b.effectiveEventTime).getTime() - new Date(a.effectiveEventTime).getTime())
            .filter((evt) => {
              const emp = employees.find((e) => e.id === evt.employeeId);
              const empName = (evt.employeeName || emp?.fullName || emp?.callingName || evt.employeeId).toLowerCase();
              const empCode = (emp?.employeeCode || '').toLowerCase();
              const q = attSearchQuery.trim().toLowerCase();
              const matchesSearch = !q || empName.includes(q) || empCode.includes(q);
              const slDate = toSLDateAndTime(evt.effectiveEventTime).date;
              const matchesMonth = !attFilterMonth || slDate.startsWith(attFilterMonth);
              return matchesSearch && matchesMonth;
            });

          // CEO Live Active Workers per Site (employees whose latest event is START or MOVE, not OFF)
          const activeWorkers = employees
            .map((emp) => {
              const empEvents = attendanceEvents
                .filter((e) => e.employeeId === emp.id)
                .sort((a, b) => new Date(b.effectiveEventTime).getTime() - new Date(a.effectiveEventTime).getTime());
              const latest = empEvents[0];
              if (!latest || latest.eventType === 'OFF') return null;
              const site = sites.find((s) => s.id === latest.siteId);
              return {
                employee: emp,
                latestEvent: latest,
                siteId: latest.siteId,
                siteName: site?.name || latest.siteName || latest.siteId,
                siteLocation: site?.location || '',
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
            .sort(
              (a, b) =>
                new Date(b.latestEvent.effectiveEventTime).getTime() -
                new Date(a.latestEvent.effectiveEventTime).getTime()
            );

          const ceoFilteredWorkers =
            ceoSelectedSiteId === 'ALL'
              ? activeWorkers
              : activeWorkers.filter((w) => w.siteId === ceoSelectedSiteId);

          return (
            <div className="space-y-6">
              {/* CEO ONLY: Currently Working Employees by Site */}
              {currentRole === 'CEO' && (
                <div className={`rounded-2xl p-6 space-y-4 ${panelCardClass}`}>
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#2EAF7D] animate-pulse" />
                        <h3 className="text-lg font-bold text-[#02353C]">
                          Live Site Workforce — Currently Working ({ceoFilteredWorkers.length})
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Select any construction site to view all employees currently clocked in there.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 w-full md:w-auto">
                      <select
                        value={ceoSelectedSiteId}
                        onChange={(e) => setCeoSelectedSiteId(e.target.value)}
                        className="w-full md:w-64 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-[#02353C] focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
                      >
                        <option value="ALL">All Sites ({activeWorkers.length} working)</option>
                        {sites.map((s) => {
                          const count = activeWorkers.filter((w) => w.siteId === s.id).length;
                          return (
                            <option key={s.id} value={s.id}>
                              {s.name} ({count} working)
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  {ceoFilteredWorkers.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 text-xs bg-slate-50 rounded-xl border border-dashed border-slate-200">
                      No employees are currently clocked in at{' '}
                      {ceoSelectedSiteId === 'ALL'
                        ? 'any site'
                        : sites.find((s) => s.id === ceoSelectedSiteId)?.name || 'this site'}
                      .
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-emerald-50/70 text-[#02353C] uppercase tracking-wider font-semibold border-y border-emerald-200/80">
                          <tr>
                            <th className="py-3 px-3">Employee</th>
                            <th className="py-3 px-3">Designation</th>
                            <th className="py-3 px-3">Current Site</th>
                            <th className="py-3 px-3">Last Action</th>
                            <th className="py-3 px-3">Since (SL Time)</th>
                            <th className="py-3 px-3 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {ceoFilteredWorkers.map((w) => (
                            <tr key={w.employee.id} className="hover:bg-slate-50/80">
                              <td className="py-3 px-3 font-bold text-slate-800">
                                {w.employee.fullName}{' '}
                                <span className="text-[11px] font-normal text-slate-400">({w.employee.employeeCode})</span>
                              </td>
                              <td className="py-3 px-3 text-slate-600">{w.employee.designation}</td>
                              <td className="py-3 px-3 font-bold text-[#02353C]">
                                {w.siteName}
                                {w.siteLocation && <span className="text-slate-400 font-normal"> • {w.siteLocation}</span>}
                              </td>
                              <td className="py-3 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded font-black text-[10px] ${
                                    w.latestEvent.eventType === 'START'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-purple-100 text-purple-800'
                                  }`}
                                >
                                  {w.latestEvent.eventType}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-slate-600">
                                {new Date(w.latestEvent.effectiveEventTime).toLocaleString('en-LK', {
                                  timeZone: 'Asia/Colombo',
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}
                              </td>
                              <td className="py-3 px-3 text-right">
                                <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  WORKING NOW
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <div className={`rounded-2xl p-6 space-y-4 ${panelCardClass}`}>
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                <div>
                  <h3 className="text-lg font-bold text-[#02353C]">Real-Time Attendance Audit Log</h3>
                  <p className="text-xs text-slate-500">
                    {currentRole === 'HR_MANAGER'
                      ? 'Search by employee or month — HR Manager can edit, delete, or add missing OFF records.'
                      : 'Attendance events stream across all sites'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  <input
                    type="text"
                    value={attSearchQuery}
                    onChange={(e) => setAttSearchQuery(e.target.value)}
                    placeholder="Search employee name..."
                    className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-800 w-44 focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
                  />
                  <input
                    type="month"
                    value={attFilterMonth}
                    onChange={(e) => setAttFilterMonth(e.target.value)}
                    className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                  />
                  {attFilterMonth && (
                    <button
                      onClick={() => setAttFilterMonth('')}
                      className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[11px] font-bold"
                      title="Show all months"
                    >
                      All
                    </button>
                  )}
                  {currentRole === 'HR_MANAGER' && onAddAttendanceEvent && (
                    <button
                      onClick={() => {
                        const todaySL = toSLDateAndTime(new Date().toISOString()).date;
                        setNewAttForm({
                          employeeId: employees[0]?.id || '',
                          eventType: 'OFF',
                          siteId: sites[0]?.id || '',
                          date: todaySL,
                          time: '17:00',
                          reason: 'Employee forgot to tap OFF — recorded by HR',
                        });
                        setAddingAttOpen(true);
                      }}
                      className="px-3 py-2 bg-[#02353C] hover:bg-[#03444d] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#3FD0C9]" />
                      <span>Add Missing Record</span>
                    </button>
                  )}
                </div>
              </div>

              {filteredAttendance.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  No attendance events found for the selected filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-semibold border-y border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Employee</th>
                        <th className="py-3 px-3">Event</th>
                        <th className="py-3 px-3">Site</th>
                        <th className="py-3 px-3">Date &amp; Time (SL)</th>
                        <th className="py-3 px-3">Audit / Reason</th>
                        {currentRole === 'HR_MANAGER' && <th className="py-3 px-3 text-right">HR Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {filteredAttendance.map((evt) => {
                        const emp = employees.find((e) => e.id === evt.employeeId);
                        const site = sites.find((s) => s.id === evt.siteId);
                        const empLabel = evt.employeeName || emp?.fullName || emp?.callingName || evt.employeeId;
                        return (
                          <tr key={evt.id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-3 font-bold text-slate-800">{empLabel}</td>
                            <td className="py-3 px-3">
                              <span
                                className={`px-2 py-0.5 rounded font-black text-[11px] ${
                                  evt.eventType === 'START'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : evt.eventType === 'MOVE'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {evt.eventType}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-semibold text-slate-700">{site?.name || evt.siteName || evt.siteId}</td>
                            <td className="py-3 px-3 font-bold text-[#02353C]">
                              {new Date(evt.effectiveEventTime).toLocaleString('en-LK', {
                                timeZone: 'Asia/Colombo',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </td>
                            <td className="py-3 px-3">
                              {evt.wasTimeAdjusted ? (
                                <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                  {evt.adjustmentReason || 'Edited'}
                                </span>
                              ) : (
                                <span className="text-slate-400">Auto-filled</span>
                              )}
                            </td>
                            {currentRole === 'HR_MANAGER' && (
                              <td className="py-3 px-3 text-right">
                                <div className="inline-flex items-center gap-1">
                                  {onUpdateAttendanceEvent && (
                                    <button
                                      onClick={() => {
                                        const sl = toSLDateAndTime(evt.effectiveEventTime);
                                        setEditingAtt(evt);
                                        setAttForm({
                                          eventType: evt.eventType,
                                          siteId: evt.siteId,
                                          date: sl.date,
                                          time: sl.time,
                                          reason: evt.adjustmentReason || 'Corrected by HR Manager',
                                        });
                                      }}
                                      className="p-1.5 text-slate-600 hover:text-[#02353C] hover:bg-slate-200 rounded-lg transition-colors"
                                      title="Edit Attendance Record"
                                    >
                                      <Edit className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {onDeleteAttendanceEvent && (
                                    <button
                                      onClick={() => {
                                        if (window.confirm(`Delete this ${evt.eventType} record for ${empLabel}?`)) {
                                          onDeleteAttendanceEvent(evt.id);
                                        }
                                      }}
                                      className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                                      title="Delete Attendance Record"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            </div>
          );
        })()}

        {/* Tab: Employees & Sites (Full HR CRUD) */}
        {activeTab === 'employees' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Employees */}
            <div className={`p-6 rounded-2xl space-y-4 ${panelCardClass}`}>
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-bold text-[#02353C]">Workforce Directory</h3>
                  <p className="text-xs text-slate-500">10–15 Employees</p>
                </div>
                {currentRole === 'HR_MANAGER' && (
                  <button
                    onClick={() => {
                      setEditingEmp(null);
                      setEmpFormError(null);
                      setEmpForm({
                        code: `CNW-E0${employees.length + 1}`,
                        fullName: '',
                        callingName: '',
                        phone: '',
                        designation: 'Mason',
                        dailyRate: 2000,
                        otRate: 300,
                        username: '',
                        password: '',
                      });
                      setEmpModalOpen(true);
                    }}
                    className="px-3 py-1.5 bg-[#02353C] hover:bg-[#03444d] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#3FD0C9]" /> Add Employee
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {employees.map((emp) => (
                  <div
                    key={emp.id}
                    className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center"
                  >
                    <div>
                      <p className="font-bold text-slate-800 text-sm">
                        {emp.fullName} ({emp.callingName})
                      </p>
                      <p className="text-xs text-slate-500">
                        {emp.employeeCode} &bull; {emp.designation}
                        {emp.username && (
                          <span className="ml-2 px-1.5 py-0.5 bg-slate-200/80 text-slate-700 rounded text-[10px] font-bold">
                            @{emp.username}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      {currentRole !== 'SYSTEM_ADMIN' && (
                        <div className="text-right">
                          <p className="text-xs font-bold text-emerald-700">Rs. {(emp.currentDailyRate ?? 2000).toLocaleString()} / day</p>
                          <p className="text-[11px] text-slate-500">OT: Rs. {emp.currentOtRate ?? 300}/hr</p>
                        </div>
                      )}

                      {(currentRole === 'HR_MANAGER' || currentRole === 'CEO') && onAddRateHistory && (
                        <button
                          onClick={() => {
                            const todaySL = toSLDateAndTime(new Date().toISOString()).date;
                            const curMonth = todaySL.slice(0, 7);
                            setRateError(null);
                            setRateForm({
                              dailyRate: emp.currentDailyRate ?? 2000,
                              otRate: emp.currentOtRate ?? 300,
                              startMode: 'month',
                              startMonth: curMonth,
                              startDate: todaySL,
                              stopMode: 'onward',
                              stopMonth: curMonth,
                              stopDate: todaySL,
                              reason: '',
                            });
                            setRateModalEmp(emp);
                          }}
                          className="px-2.5 py-1.5 bg-[#E8F8FA] hover:bg-[#00A6B5]/20 text-[#006D77] border border-[#00A6B5]/30 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors"
                          title="Schedule Salary / OT Rate by Date Range or Month"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Rate Period</span>
                        </button>
                      )}

                      {currentRole === 'HR_MANAGER' && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingEmp(emp);
                              setEmpFormError(null);
                              setEmpForm({
                                code: emp.employeeCode,
                                fullName: emp.fullName,
                                callingName: emp.callingName,
                                phone: emp.phone || '',
                                designation: emp.designation,
                                dailyRate: emp.currentDailyRate,
                                otRate: emp.currentOtRate,
                                username: emp.username || '',
                                password: '',
                              });
                              setEmpModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200 rounded-lg transition-colors"
                            title="Edit Employee"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {onDeleteEmployee && (
                            <button
                              onClick={() => {
                                if (window.confirm(`Remove ${emp.fullName} from active employees?`)) {
                                  onDeleteEmployee(emp.id);
                                }
                              }}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Delete Employee"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Sites */}
            <div className={`p-6 rounded-2xl space-y-4 ${panelCardClass}`}>
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-bold text-[#02353C]">Construction Sites</h3>
                  <p className="text-xs text-slate-500">Active project locations</p>
                </div>
                {currentRole === 'HR_MANAGER' && (
                  <button
                    onClick={() => {
                      setEditingSite(null);
                      setSiteForm({
                        siteCode: `CNW-S0${sites.length + 1}`,
                        name: '',
                        location: '',
                        address: '',
                      });
                      setSiteModalOpen(true);
                    }}
                    className="px-3 py-1.5 bg-[#02353C] hover:bg-[#03444d] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#3FD0C9]" /> Add Site
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {sites.map((site) => (
                  <div
                    key={site.id}
                    className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center"
                  >
                    <div>
                      <p className="font-bold text-slate-800 text-sm">{site.name}</p>
                      <p className="text-xs text-slate-500">{site.location} &bull; {site.siteCode}</p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                        ACTIVE
                      </span>

                      {currentRole === 'HR_MANAGER' && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingSite(site);
                              setSiteForm({
                                siteCode: site.siteCode,
                                name: site.name,
                                location: site.location,
                                address: site.address || '',
                              });
                              setSiteModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200 rounded-lg transition-colors"
                            title="Edit Site"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {onDeleteSite && sites.length > 1 && (
                            <button
                              onClick={() => onDeleteSite(site.id)}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Delete Site"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab: Payroll & Approval */}
        {activeTab === 'payroll' && currentRole !== 'SYSTEM_ADMIN' && (() => {
          // Sort Daily Payrolls newest-first (LIFO)
          const sortedDailyPayrolls = [...dailyPayrolls].sort((a, b) => {
            const tA = a.startEvt ? new Date(a.startEvt.effectiveEventTime).getTime() : 0;
            const tB = b.startEvt ? new Date(b.startEvt.effectiveEventTime).getTime() : 0;
            return tB - tA;
          });

          // Per-Employee Salary, Working Days, OT & Advances Summary (HR Manager & CEO)
          const empSalarySummaries = employees
            .filter((emp) => {
              const q = salarySummarySearch.trim().toLowerCase();
              if (!q) return true;
              return (
                emp.fullName.toLowerCase().includes(q) ||
                emp.callingName.toLowerCase().includes(q) ||
                emp.employeeCode.toLowerCase().includes(q)
              );
            })
            .map((emp) => {
              const empPayrolls = dailyPayrolls.filter((row) => {
                if (row.employee?.id !== emp.id || !row.calc || !row.startEvt) return false;
                if (!salarySummaryMonth) return true;
                const slDate = toSLDateAndTime(row.startEvt.effectiveEventTime).date;
                return slDate.startsWith(salarySummaryMonth);
              });

              const workingDays = empPayrolls.filter((r) => (r.calc?.basePay ?? 0) > 0).length;
              const totalOT = round2(empPayrolls.reduce((s, r) => s + (r.calc?.overtimeHours || 0), 0));
              const grossSalary = round2(empPayrolls.reduce((s, r) => s + (r.calc?.netDailyPay || 0), 0));

              const empAdvances = advances.filter((a) => {
                if (a.employeeId !== emp.id) return false;
                if (!salarySummaryMonth) return true;
                return (a.workMonth || a.recordedAt.slice(0, 7)) === salarySummaryMonth;
              });
              const totalAdv = round2(empAdvances.reduce((s, a) => s + (a.amount || 0), 0));
              const netToPay = round2(Math.max(0, grossSalary - totalAdv));

              return {
                employee: emp,
                workingDays,
                totalOT,
                grossSalary,
                totalAdv,
                netToPay,
              };
            });

          return (
          <div className="space-y-6">
          {/* Employee Salary, Working Days, OT & Advance Deduction Summary (HR & CEO) */}
          <div className={`p-6 rounded-2xl space-y-4 ${panelCardClass}`}>
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#02353C]">
                  Employee Salary &amp; Advances Summary ({salarySummaryMonth || 'All Time'})
                </h3>
                <p className="text-xs text-slate-500">
                  Filter by employee name or month to view working days, OT hours, gross salary, advances taken, and net amount remaining to pay.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                <input
                  type="text"
                  value={salarySummarySearch}
                  onChange={(e) => setSalarySummarySearch(e.target.value)}
                  placeholder="Filter by employee name..."
                  className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-800 w-48 focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
                />
                <input
                  type="month"
                  value={salarySummaryMonth}
                  onChange={(e) => setSalarySummaryMonth(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                />
                {salarySummaryMonth && (
                  <button
                    onClick={() => setSalarySummaryMonth('')}
                    className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[11px] font-bold"
                    title="Show all months"
                  >
                    All
                  </button>
                )}
              </div>
            </div>

            {empSalarySummaries.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No matching employees found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider font-semibold border-y border-slate-200">
                    <tr>
                      <th className="py-3 px-3">Employee</th>
                      <th className="py-3 px-3 text-right">Working Days</th>
                      <th className="py-3 px-3 text-right">Total OT (hrs)</th>
                      <th className="py-3 px-3 text-right">Gross Salary (LKR)</th>
                      <th className="py-3 px-3 text-right">Total Advances (LKR)</th>
                      <th className="py-3 px-3 text-right">Net Payable (LKR)</th>
                      {(currentRole === 'HR_MANAGER' || currentRole === 'CEO') && onAddAdvance && (
                        <th className="py-3 px-3 text-right">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {empSalarySummaries.map((item) => {
                      const recent24h = getRecent24hAdvances(item.employee.id);
                      return (
                      <tr key={item.employee.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-3">
                          <p className="font-bold text-slate-800">{item.employee.fullName}</p>
                          <p className="text-[11px] text-slate-400">
                            {item.employee.employeeCode} &bull; {item.employee.designation}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-[#02353C]">{item.workingDays} days</td>
                        <td className="py-3 px-3 text-right font-bold text-amber-700">
                          {Number(item.totalOT.toFixed(2))} hrs
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-slate-700">
                          Rs. {item.grossSalary.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-amber-700">
                          {item.totalAdv > 0 ? `- Rs. ${item.totalAdv.toLocaleString()}` : 'Rs. 0'}
                        </td>
                        <td className="py-3 px-3 text-right font-black text-emerald-700 text-sm">
                          Rs. {item.netToPay.toLocaleString()}
                        </td>
                        {(currentRole === 'HR_MANAGER' || currentRole === 'CEO') && onAddAdvance && (
                          <td className="py-3 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setAdvModalEmp(item.employee);
                                setMgmtAdvAmount('');
                                setMgmtAdvDesc('');
                                setMgmtAdvError(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold transition-colors"
                              title="Record advance or early salary payment for this employee"
                            >
                              <Plus className="w-3 h-3" />
                              Advance
                              {recent24h.length > 0 && (
                                <span
                                  className="ml-0.5 w-2 h-2 rounded-full bg-amber-500"
                                  title="Advance recorded in the last 24 hours"
                                />
                              )}
                            </button>
                          </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={`p-6 rounded-2xl space-y-6 ${panelCardClass}`}>
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#02353C]">Daily & Monthly Payroll</h3>
                <p className="text-xs text-slate-500">Calculated strictly according to CNW rules confirmed by owner (Newest first)</p>
              </div>

              {/* Status Badge */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 font-semibold">Status:</span>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black tracking-wide ${
                    payrollStatus === 'DRAFT'
                      ? 'bg-slate-100 text-slate-700 border border-slate-300'
                      : payrollStatus === 'SUBMITTED'
                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                      : payrollStatus === 'APPROVED'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : 'bg-rose-100 text-rose-800 border border-rose-300'
                  }`}
                >
                  {payrollStatus}
                </span>
              </div>
            </div>

            {/* Calculations Table (LIFO - Newest First) */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider font-semibold border-y border-slate-200">
                  <tr>
                    <th className="py-3 px-3">Employee</th>
                    <th className="py-3 px-3">Shift (START &rarr; OFF)</th>
                    <th className="py-3 px-3">Elapsed</th>
                    <th className="py-3 px-3">Unpaid Lunch</th>
                    <th className="py-3 px-3">Paid Hours</th>
                    <th className="py-3 px-3">OT (hrs)</th>
                    <th className="py-3 px-3">Shortage</th>
                    <th className="py-3 px-3">Base</th>
                    <th className="py-3 px-3">Net Daily Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {sortedDailyPayrolls.map((row) => (
                    <tr key={row.sessionGroupId} className="hover:bg-slate-50/80">
                      <td className="py-3 px-3 font-bold text-slate-800">{row.employee.callingName}</td>
                      <td className="py-3 px-3">
                        {row.isMissingOff ? (
                          <span className="text-rose-600 font-bold flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" /> Missing OFF
                          </span>
                        ) : (
                          <div>
                            <span className="text-[10px] font-bold text-slate-400 block">
                              {row.calc?.workDate}
                              {row.calc && row.calc.basePay === 0 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px]">
                                  OT Shift
                                </span>
                              )}
                            </span>
                            <span>
                              {new Date(row.startEvt!.effectiveEventTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} → {new Date(row.offEvt!.effectiveEventTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">{row.calc ? Number(row.calc.elapsedHours.toFixed(2)) : '-'} h</td>
                      <td className="py-3 px-3">{row.calc ? Number(row.calc.unpaidBreakHours.toFixed(2)) : '-'} h</td>
                      <td className="py-3 px-3 font-bold text-[#02353C]">{row.calc ? Number(row.calc.paidHours.toFixed(2)) : '-'} h</td>
                      <td className="py-3 px-3 text-amber-700 font-bold">{row.calc ? Number(row.calc.overtimeHours.toFixed(2)) : 0} h</td>
                      <td className="py-3 px-3 text-rose-600">
                        {row.calc?.shortageHours ? `-${Number(row.calc.shortageHours.toFixed(2))}h (Rs. ${round2(row.calc.shortageDeduction).toLocaleString()})` : '0'}
                      </td>
                      <td className="py-3 px-3">Rs. {round2(row.calc?.basePay ?? row.employee.currentDailyRate).toLocaleString()}</td>
                      <td className="py-3 px-3 font-black text-emerald-700">
                        Rs. {row.calc ? round2(row.calc.netDailyPay).toLocaleString() : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Approval Workflow Controls & Google Sheets integration */}
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleExportCSV}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs flex items-center gap-1.5 border border-slate-300"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Export CSV
                </button>

                <a
                  href="https://docs.google.com/spreadsheets/d/1AFXJ4m4aws1-s9mUbdf_UxrMmN_4xyJJIjo17RikV1c/edit?usp=sharing"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold rounded-xl text-xs flex items-center gap-1.5 border border-emerald-300 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Open CNW Google Sheet</span>
                </a>
              </div>

              {/* HR Actions */}
              {currentRole === 'HR_MANAGER' && payrollStatus === 'DRAFT' && (
                <button
                  onClick={() => setPayrollStatus('SUBMITTED')}
                  className="px-5 py-2.5 bg-[#02353C] hover:bg-[#03444d] text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-md"
                >
                  <Send className="w-4 h-4 text-[#3FD0C9]" /> Submit to CEO for Approval
                </button>
              )}

              {/* CEO Actions (Mr. Jayantha Weerathunga) */}
              {currentRole === 'CEO' && payrollStatus === 'SUBMITTED' && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowRejectBox(true)}
                    className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold rounded-xl text-xs flex items-center gap-1.5 border border-rose-300"
                  >
                    <XCircle className="w-4 h-4 text-rose-600" /> Reject
                  </button>
                  <button
                    onClick={() => setPayrollStatus('APPROVED')}
                    className="px-5 py-2.5 bg-[#2EAF7D] hover:bg-[#259b6c] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md"
                  >
                    <CheckCircle className="w-4 h-4 text-white" /> Approve Payroll
                  </button>
                </div>
              )}

              {payrollStatus === 'APPROVED' && (
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
                  <CheckCircle className="w-4 h-4 text-emerald-600" /> Officially Finalized & Approved by CEO Mr. Jayantha Weerathunga
                </div>
              )}
            </div>

            {/* Rejection input box */}
            {showRejectBox && currentRole === 'CEO' && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-2">
                <label className="block text-xs font-bold text-rose-900">
                  Mandatory CEO Rejection Reason:
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. Overtime hours for Kamal Perera need site verification"
                  className="w-full p-2.5 bg-white border border-rose-300 rounded-lg text-xs"
                />
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    onClick={() => setShowRejectBox(false)}
                    className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (rejectReason.trim()) {
                        setPayrollStatus('REJECTED');
                        setShowRejectBox(false);
                      }
                    }}
                    className="px-3 py-1.5 bg-rose-600 text-white font-bold text-xs rounded-lg"
                  >
                    Confirm Rejection
                  </button>
                </div>
              </div>
            )}

            {/* SPECIAL HR OPTION: Dedicated Individual Employee Monthly CSV Download */}
            {currentRole === 'HR_MANAGER' && (
              <div className="pt-6 border-t border-slate-200">
                <div className="p-5 bg-gradient-to-br from-slate-50 to-emerald-50/40 rounded-2xl border border-emerald-200/80 space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-[#02353C] flex items-center gap-2">
                      <Download className="w-4 h-4 text-[#2EAF7D]" />
                      Download Individual Employee Monthly Attendance (Structured CSV)
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Generate and download an official attendance record containing only the selected employee's shifts, hours, and pay breakdown for any specific month.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Select Employee (ID / Name)
                      </label>
                      <select
                        value={selectedEmpForReport}
                        onChange={(e) => setSelectedEmpForReport(e.target.value)}
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
                      >
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.fullName} ({emp.employeeCode})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Billing Month (YYYY-MM)
                      </label>
                      <input
                        type="month"
                        value={selectedMonthForReport}
                        onChange={(e) => setSelectedMonthForReport(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
                      />
                    </div>

                    <div>
                      <button
                        onClick={handleDownloadSingleEmployeeReport}
                        className="w-full py-2.5 px-4 bg-[#02353C] hover:bg-[#03444d] text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all"
                      >
                        <Download className="w-4 h-4 text-[#3FD0C9]" />
                        <span>Download Employee CSV</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
          </div>
          );
        })()}

        {/* Tab: Advances & Petty Cash Management (HR Manager & CEO) */}
        {activeTab === 'cash' && currentRole !== 'SYSTEM_ADMIN' && (() => {
          const monthAdvances = advances
            .filter((a) => (a.workMonth || a.recordedAt.slice(0, 7)) === selectedCashMonth)
            .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
          const monthPettyCash = pettyCashRecords
            .filter((p) => (p.workMonth || p.recordedAt.slice(0, 7)) === selectedCashMonth)
            .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

          const totalMonthAdvances = round2(monthAdvances.reduce((s, a) => s + a.amount, 0));
          const totalPCReceived = round2(
            monthPettyCash
              .filter((p) => p.recordType === 'RECEIVED')
              .reduce((s, p) => s + p.amount, 0)
          );
          const totalPCSpent = round2(
            monthPettyCash
              .filter((p) => p.recordType === 'SPENT')
              .reduce((s, p) => s + p.amount, 0)
          );
          const pcBalance = round2(totalPCReceived - totalPCSpent);

          // Calculate running balance chronologically, then reverse for LIFO (newest-first) display
          let runningBal = 0;
          const pettyCashRows = monthPettyCash
            .map((r) => {
              const emp = employees.find((e) => e.id === r.employeeId);
              runningBal = round2(runningBal + (r.recordType === 'RECEIVED' ? r.amount : -r.amount));
              return {
                ...r,
                resolvedName: r.employeeName || emp?.fullName || r.employeeId,
                runningBal,
              };
            })
            .reverse();

          return (
            <div className="space-y-6">
              {/* Top Filter & PDF Download Bar */}
              <div className={`p-5 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 ${panelCardClass}`}>
                <div>
                  <h3 className="text-lg font-bold text-[#02353C] flex items-center gap-2">
                    <Wallet className="w-5 h-5 text-[#2EAF7D]" />
                    Salary Advances &amp; Company Petty Cash
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Salary advances are automatically deducted from monthly salary. Petty cash is tracked separately for company expenses.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                  <input
                    type="month"
                    value={selectedCashMonth}
                    onChange={(e) => setSelectedCashMonth(e.target.value)}
                    className="p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                  />
                  <button
                    onClick={() => downloadPettyCashPDF(selectedCashMonth, pettyCashRecords, employees)}
                    className="px-4 py-2.5 bg-[#02353C] hover:bg-[#03444d] text-white font-bold text-xs rounded-xl flex items-center gap-2 shadow-sm transition-all"
                  >
                    <FileText className="w-4 h-4 text-[#3FD0C9]" />
                    <span>Download Petty Cash PDF ({selectedCashMonth})</span>
                  </button>
                </div>
              </div>

              {/* Petty Cash Section */}
              <div className={`p-6 rounded-2xl space-y-4 ${panelCardClass}`}>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h4 className="text-base font-bold text-[#02353C]">Company Petty Cash Ledger ({selectedCashMonth})</h4>
                    <p className="text-xs text-slate-500">All employees&apos; received &amp; spent company cash — NOT deducted from salary</p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Received: Rs. {totalPCReceived.toLocaleString()}
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-800 border border-rose-200">
                      Spent: Rs. {totalPCSpent.toLocaleString()}
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-900 border border-blue-200">
                      Balance: Rs. {pcBalance.toLocaleString()}
                    </span>
                  </div>
                </div>

                {pettyCashRows.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    No petty cash records for {selectedCashMonth}.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider font-semibold border-y border-slate-200">
                        <tr>
                          <th className="py-3 px-3">Date &amp; Time</th>
                          <th className="py-3 px-3">Employee</th>
                          <th className="py-3 px-3">Type</th>
                          <th className="py-3 px-3">Description / Reason</th>
                          <th className="py-3 px-3 text-right">Received (LKR)</th>
                          <th className="py-3 px-3 text-right">Spent (LKR)</th>
                          <th className="py-3 px-3 text-right">Balance (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {pettyCashRows.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/80">
                            <td className="py-2.5 px-3 text-slate-500">
                              {new Date(row.recordedAt).toLocaleString('en-LK', {
                                timeZone: 'Asia/Colombo',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-slate-800">{row.resolvedName}</td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  row.recordType === 'RECEIVED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {row.recordType}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{row.description}</td>
                            <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                              {row.recordType === 'RECEIVED' ? `Rs. ${row.amount.toLocaleString()}` : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-rose-700">
                              {row.recordType === 'SPENT' ? `Rs. ${row.amount.toLocaleString()}` : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-blue-900">
                              Rs. {row.runningBal.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Salary Advances Section */}
              <div className={`p-6 rounded-2xl space-y-4 ${panelCardClass}`}>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h4 className="text-base font-bold text-[#02353C]">Salary Advances Taken ({selectedCashMonth})</h4>
                    <p className="text-xs text-slate-500">Automatically deducted from each employee&apos;s calculated monthly salary</p>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 text-xs font-extrabold">
                    Total Advances: Rs. {totalMonthAdvances.toLocaleString()}
                  </span>
                </div>

                {monthAdvances.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    No salary advances recorded for {selectedCashMonth}.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider font-semibold border-y border-slate-200">
                        <tr>
                          <th className="py-3 px-3">Date &amp; Time</th>
                          <th className="py-3 px-3">Employee</th>
                          <th className="py-3 px-3">Description (Optional)</th>
                          <th className="py-3 px-3 text-right">Advance Amount (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {monthAdvances.map((adv) => {
                          const emp = employees.find((e) => e.id === adv.employeeId);
                          return (
                            <tr key={adv.id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3 text-slate-500">
                                {new Date(adv.recordedAt).toLocaleString('en-LK', {
                                  timeZone: 'Asia/Colombo',
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-800">
                                {adv.employeeName || emp?.fullName || adv.employeeId}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {adv.description || <span className="text-slate-400 italic">No description</span>}
                              </td>
                              <td className="py-2.5 px-3 text-right font-black text-amber-700">
                                - Rs. {adv.amount.toLocaleString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Employee Modal (Add / Edit - HR Manager Only) */}
      {empModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 border border-slate-200 space-y-4 my-auto">
            <div>
              <h3 className="text-lg font-bold text-[#02353C]">
                {editingEmp ? 'Edit Employee Profile' : 'Register New Employee (HR Only)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {editingEmp
                  ? 'Changes sync automatically to Cloudflare D1 and Google Sheets.'
                  : 'Assign login credentials manually. Database & Google Sheets update automatically.'}
              </p>
            </div>

            {empFormError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700">
                {empFormError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Employee Code</label>
                <input
                  type="text"
                  value={empForm.code}
                  onChange={(e) => setEmpForm({ ...empForm, code: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={empForm.fullName}
                    onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })}
                    placeholder="e.g. Sunil Perera"
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Calling Name *</label>
                  <input
                    type="text"
                    value={empForm.callingName}
                    onChange={(e) => setEmpForm({ ...empForm, callingName: e.target.value })}
                    placeholder="e.g. Sunil"
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
                  <input
                    type="text"
                    value={empForm.phone}
                    onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    placeholder="+9477..."
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Designation</label>
                  <select
                    value={empForm.designation}
                    onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-800"
                  >
                    <option value="Mason">Mason</option>
                    <option value="Senior Mason">Senior Mason</option>
                    <option value="Carpenter">Carpenter</option>
                    <option value="Electrician">Electrician</option>
                    <option value="Technician">Technician</option>
                    <option value="Painter">Painter</option>
                    <option value="Labourer">Labourer</option>
                    <option value="Site Worker">Site Worker</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Daily Salary (LKR)</label>
                  <input
                    type="number"
                    value={empForm.dailyRate}
                    onChange={(e) => setEmpForm({ ...empForm, dailyRate: Number(e.target.value) })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">OT Rate / Hr (LKR)</label>
                  <input
                    type="number"
                    value={empForm.otRate}
                    onChange={(e) => setEmpForm({ ...empForm, otRate: Number(e.target.value) })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-emerald-700"
                  />
                </div>
              </div>

              {/* Login Credentials Section */}
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                <p className="text-[11px] font-bold text-[#02353C] uppercase tracking-wide">
                  {editingEmp ? 'Reset Employee Password (Optional)' : 'Employee Login Credentials (Give to Worker)'}
                </p>
                <div className={editingEmp ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2'}>
                  {!editingEmp && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Username *</label>
                      <input
                        type="text"
                        value={empForm.username}
                        onChange={(e) => setEmpForm({ ...empForm, username: e.target.value })}
                        placeholder="e.g. sunil"
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {editingEmp ? 'New Password (leave blank to keep current)' : 'Password * (e.g. 1234)'}
                    </label>
                    <input
                      type="text"
                      value={empForm.password}
                      onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
                      placeholder={editingEmp ? 'Enter new password to reset' : 'e.g. 1234'}
                      className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEmpModalOpen(false)}
                className="py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 bg-slate-100 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={empSaving}
                onClick={handleSaveEmployee}
                className="py-2.5 rounded-xl font-bold text-white bg-[#02353C] hover:bg-[#03444d] text-xs disabled:opacity-60"
              >
                {empSaving ? 'Saving & Syncing...' : editingEmp ? 'Update Employee' : 'Register Employee'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Site Modal (Add / Edit) */}
      {siteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 border border-slate-200 space-y-4">
            <h3 className="text-lg font-bold text-[#02353C]">
              {editingSite ? 'Edit Construction Site' : 'Add Construction Site'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Site Code</label>
                <input
                  type="text"
                  value={siteForm.siteCode}
                  onChange={(e) => setSiteForm({ ...siteForm, siteCode: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Site Name</label>
                <input
                  type="text"
                  value={siteForm.name}
                  onChange={(e) => setSiteForm({ ...siteForm, name: e.target.value })}
                  placeholder="e.g. Colombo High-Rise"
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Location / Area</label>
                  <input
                    type="text"
                    value={siteForm.location}
                    onChange={(e) => setSiteForm({ ...siteForm, location: e.target.value })}
                    placeholder="e.g. Colombo 03"
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Address</label>
                  <input
                    type="text"
                    value={siteForm.address}
                    onChange={(e) => setSiteForm({ ...siteForm, address: e.target.value })}
                    placeholder="Road/Street"
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setSiteModalOpen(false)}
                className="py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveSite}
                className="py-2.5 rounded-xl font-bold text-white bg-[#02353C] hover:bg-[#03444d]"
              >
                Save Site
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HR Manager: Edit Attendance Record Modal */}
      {editingAtt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 border border-slate-200 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#02353C]">Edit Attendance Record</h3>
              <p className="text-xs text-slate-500">
                Updates Cloudflare D1 and Google Sheets immediately.
              </p>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Event Type</label>
                  <select
                    value={attForm.eventType}
                    onChange={(e) => setAttForm({ ...attForm, eventType: e.target.value as 'START' | 'MOVE' | 'OFF' })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  >
                    <option value="START">START</option>
                    <option value="MOVE">MOVE</option>
                    <option value="OFF">OFF</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Site</label>
                  <select
                    value={attForm.siteId}
                    onChange={(e) => setAttForm({ ...attForm, siteId: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Date (SL)</label>
                  <input
                    type="date"
                    value={attForm.date}
                    onChange={(e) => setAttForm({ ...attForm, date: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Time (SL)</label>
                  <input
                    type="time"
                    value={attForm.time}
                    onChange={(e) => setAttForm({ ...attForm, time: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">HR Correction Reason</label>
                <input
                  type="text"
                  value={attForm.reason}
                  onChange={(e) => setAttForm({ ...attForm, reason: e.target.value })}
                  placeholder="e.g. Employee forgot to tap OFF"
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setEditingAtt(null)}
                className="py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 bg-slate-100 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!attForm.date || !attForm.time || !onUpdateAttendanceEvent) return;
                  const newISO = new Date(`${attForm.date}T${attForm.time}:00+05:30`).toISOString();
                  await onUpdateAttendanceEvent({
                    ...editingAtt,
                    eventType: attForm.eventType,
                    siteId: attForm.siteId,
                    effectiveEventTime: newISO,
                    wasTimeAdjusted: true,
                    adjustmentReason: attForm.reason.trim() || 'Corrected by HR Manager',
                  });
                  setEditingAtt(null);
                }}
                className="py-2.5 rounded-xl font-bold text-white bg-[#02353C] hover:bg-[#03444d] text-xs"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HR Manager: Add Missing Attendance Record Modal (e.g., Forgotten OFF) */}
      {addingAttOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 border border-slate-200 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#02353C]">Add Missing Attendance Record</h3>
              <p className="text-xs text-slate-500">
                Use this if an employee forgot to tap OFF or START on a specific day.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Employee</label>
                <select
                  value={newAttForm.employeeId}
                  onChange={(e) => setNewAttForm({ ...newAttForm, employeeId: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Event Type</label>
                  <select
                    value={newAttForm.eventType}
                    onChange={(e) => setNewAttForm({ ...newAttForm, eventType: e.target.value as 'START' | 'MOVE' | 'OFF' })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  >
                    <option value="OFF">OFF (Close Shift)</option>
                    <option value="START">START</option>
                    <option value="MOVE">MOVE</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Site</label>
                  <select
                    value={newAttForm.siteId}
                    onChange={(e) => setNewAttForm({ ...newAttForm, siteId: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Date (SL)</label>
                  <input
                    type="date"
                    value={newAttForm.date}
                    onChange={(e) => setNewAttForm({ ...newAttForm, date: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Time (SL)</label>
                  <input
                    type="time"
                    value={newAttForm.time}
                    onChange={(e) => setNewAttForm({ ...newAttForm, time: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">HR Reason</label>
                <input
                  type="text"
                  value={newAttForm.reason}
                  onChange={(e) => setNewAttForm({ ...newAttForm, reason: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setAddingAttOpen(false)}
                className="py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 bg-slate-100 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!newAttForm.employeeId || !newAttForm.date || !newAttForm.time || !onAddAttendanceEvent) return;
                  const emp = employees.find((e) => e.id === newAttForm.employeeId);
                  const site = sites.find((s) => s.id === newAttForm.siteId);
                  const effectiveISO = new Date(`${newAttForm.date}T${newAttForm.time}:00+05:30`).toISOString();
                  const nowISO = new Date().toISOString();

                  // If adding an OFF, link to the employee's latest unclosed START session if present
                  const empStart = [...attendanceEvents]
                    .reverse()
                    .find((e) => e.employeeId === newAttForm.employeeId && e.eventType === 'START');
                  const sessionGroupId =
                    newAttForm.eventType === 'OFF' && empStart
                      ? empStart.sessionGroupId
                      : `sess-hr-${Date.now()}`;

                  await onAddAttendanceEvent({
                    id: `evt-hr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                    sessionGroupId,
                    employeeId: newAttForm.employeeId,
                    siteId: newAttForm.siteId,
                    employeeName: emp?.fullName,
                    siteName: site?.name,
                    eventType: newAttForm.eventType,
                    deviceTimestamp: nowISO,
                    isOfflineCreated: false,
                    rawPopulatedTime: effectiveISO,
                    effectiveEventTime: effectiveISO,
                    wasTimeAdjusted: true,
                    adjustmentReason: newAttForm.reason.trim() || 'Recorded manually by HR Manager',
                    createdUserId: 'usr-hr-001',
                    createdAt: nowISO,
                  });
                  setAddingAttOpen(false);
                }}
                className="py-2.5 rounded-xl font-bold text-white bg-[#02353C] hover:bg-[#03444d] text-xs"
              >
                Save Record
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HR Manager & CEO: Schedule Salary / OT Rate by Month or Date Range */}
      {rateModalEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6 border border-slate-200 space-y-4 my-auto">
            <div>
              <h3 className="text-lg font-bold text-[#003B46] flex items-center gap-2">
                <Calendar className="w-5 h-5 text-[#006D77]" />
                <span>Salary &amp; OT Rate Schedule — {rateModalEmp.fullName}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Set a new Daily Salary or OT Rate for a specific project period (month/date range) or permanently onward. Past months outside this period stay protected.
              </p>
            </div>

            {rateError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700">
                {rateError}
              </div>
            )}

            <div className="space-y-3">
              {/* New Daily & OT Rates */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Daily Salary (LKR)</label>
                  <input
                    type="number"
                    min="0"
                    value={rateForm.dailyRate}
                    onChange={(e) => setRateForm({ ...rateForm, dailyRate: Number(e.target.value) })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">OT Rate / Hr (LKR)</label>
                  <input
                    type="number"
                    min="0"
                    value={rateForm.otRate}
                    onChange={(e) => setRateForm({ ...rateForm, otRate: Number(e.target.value) })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-emerald-700"
                  />
                </div>
              </div>

              {/* START Period (Month or Exact Date) */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-[#003B46]">Start (Effective From)</label>
                  <div className="flex gap-1 bg-white p-0.5 rounded-lg border border-slate-200 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setRateForm({ ...rateForm, startMode: 'month' })}
                      className={`px-2 py-0.5 rounded-md ${
                        rateForm.startMode === 'month' ? 'bg-[#006D77] text-white' : 'text-slate-600'
                      }`}
                    >
                      Month
                    </button>
                    <button
                      type="button"
                      onClick={() => setRateForm({ ...rateForm, startMode: 'date' })}
                      className={`px-2 py-0.5 rounded-md ${
                        rateForm.startMode === 'date' ? 'bg-[#006D77] text-white' : 'text-slate-600'
                      }`}
                    >
                      Exact Date
                    </button>
                  </div>
                </div>
                {rateForm.startMode === 'month' ? (
                  <input
                    type="month"
                    value={rateForm.startMonth}
                    onChange={(e) => setRateForm({ ...rateForm, startMonth: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800"
                  />
                ) : (
                  <input
                    type="date"
                    value={rateForm.startDate}
                    onChange={(e) => setRateForm({ ...rateForm, startDate: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800"
                  />
                )}
              </div>

              {/* STOP Period (Default: Onward, or Month / Exact Date) */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <label className="text-xs font-bold text-[#003B46]">Stop (Effective Until)</label>
                  <div className="flex gap-1 bg-white p-0.5 rounded-lg border border-slate-200 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setRateForm({ ...rateForm, stopMode: 'onward' })}
                      className={`px-2 py-0.5 rounded-md ${
                        rateForm.stopMode === 'onward' ? 'bg-[#006D77] text-white' : 'text-slate-600'
                      }`}
                    >
                      Onward (Default)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRateForm({ ...rateForm, stopMode: 'month' })}
                      className={`px-2 py-0.5 rounded-md ${
                        rateForm.stopMode === 'month' ? 'bg-[#006D77] text-white' : 'text-slate-600'
                      }`}
                    >
                      Month
                    </button>
                    <button
                      type="button"
                      onClick={() => setRateForm({ ...rateForm, stopMode: 'date' })}
                      className={`px-2 py-0.5 rounded-md ${
                        rateForm.stopMode === 'date' ? 'bg-[#006D77] text-white' : 'text-slate-600'
                      }`}
                    >
                      Exact Date
                    </button>
                  </div>
                </div>
                {rateForm.stopMode === 'onward' && (
                  <p className="text-[11px] text-emerald-700 font-semibold">
                    Applies continuously from the Start date onward (no end date).
                  </p>
                )}
                {rateForm.stopMode === 'month' && (
                  <input
                    type="month"
                    value={rateForm.stopMonth}
                    onChange={(e) => setRateForm({ ...rateForm, stopMonth: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800"
                  />
                )}
                {rateForm.stopMode === 'date' && (
                  <input
                    type="date"
                    value={rateForm.stopDate}
                    onChange={(e) => setRateForm({ ...rateForm, stopDate: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Project / Reason <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={rateForm.reason}
                  onChange={(e) => setRateForm({ ...rateForm, reason: e.target.value })}
                  placeholder="e.g. Katugasthota Site high-weight project period"
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              {/* Existing Rate History for this Employee */}
              {(() => {
                const empRates = rateHistory.filter((r) => r.employeeId === rateModalEmp.id);
                if (empRates.length === 0) return null;
                return (
                  <div className="pt-2 border-t border-slate-200 space-y-1.5">
                    <p className="text-[11px] font-bold uppercase text-slate-500">
                      Active &amp; Scheduled Rate Periods ({empRates.length})
                    </p>
                    <div className="max-h-36 overflow-y-auto space-y-1.5">
                      {empRates.map((r) => (
                        <div
                          key={r.id}
                          className="p-2 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between text-[11px]"
                        >
                          <div>
                            <span className="font-bold text-[#003B46]">
                              Rs. {r.dailyRate.toLocaleString()}/day &bull; OT Rs. {r.otRate}/hr
                            </span>
                            <p className="text-slate-500">
                              {r.effectiveFrom} &rarr;{' '}
                              <span className="font-semibold text-[#006D77]">{r.effectiveTo || 'Onward'}</span>
                              {r.reason && ` • ${r.reason}`}
                            </p>
                          </div>
                          {onDeleteRateHistory && (
                            <button
                              type="button"
                              onClick={() => onDeleteRateHistory(r.id)}
                              className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                              title="Remove rate period"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRateModalEmp(null)}
                className="py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 bg-slate-100 text-xs"
              >
                Close
              </button>
              <button
                type="button"
                disabled={rateSaving}
                onClick={async () => {
                  setRateError(null);
                  const effectiveFrom =
                    rateForm.startMode === 'month' ? `${rateForm.startMonth}-01` : rateForm.startDate;
                  const effectiveTo =
                    rateForm.stopMode === 'onward'
                      ? null
                      : rateForm.stopMode === 'month'
                      ? getLastDayOfMonth(rateForm.stopMonth)
                      : rateForm.stopDate;

                  if (!effectiveFrom) {
                    setRateError('Please select a valid Start month or date.');
                    return;
                  }
                  if (effectiveTo && effectiveTo < effectiveFrom) {
                    setRateError('Stop date cannot be earlier than Start date.');
                    return;
                  }
                  if (!onAddRateHistory) return;

                  setRateSaving(true);
                  try {
                    await onAddRateHistory({
                      id: `rate-${rateModalEmp.id}-${Date.now()}`,
                      employeeId: rateModalEmp.id,
                      dailyRate: Number(rateForm.dailyRate),
                      otRate: Number(rateForm.otRate),
                      effectiveFrom,
                      effectiveTo,
                      changedByUserId: currentRole === 'CEO' ? 'usr-ceo-001' : 'usr-hr-001',
                      reason: rateForm.reason.trim() || undefined,
                      createdAt: new Date().toISOString(),
                    });
                    pushMgmtNotification(
                      'Rate Schedule Saved',
                      `Updated ${rateModalEmp.fullName}'s rate to Rs. ${Number(rateForm.dailyRate).toLocaleString()}/day & Rs. ${Number(rateForm.otRate).toLocaleString()}/hr OT (${effectiveFrom} → ${effectiveTo || 'Onward'}).`,
                      'success'
                    );
                    setRateModalEmp(null);
                  } finally {
                    setRateSaving(false);
                  }
                }}
                className="py-2.5 rounded-xl font-bold text-white bg-[#006D77] hover:bg-[#004B57] text-xs disabled:opacity-60"
              >
                {rateSaving ? 'Saving...' : 'Save Rate Schedule'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HR Manager & CEO Record Advance / Early Salary Payment Modal */}
      {advModalEmp && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#02353C]">
                  Record Advance / Early Salary Payment
                </h3>
                <p className="text-xs text-slate-500">
                  {advModalEmp.fullName} ({advModalEmp.employeeCode}) &bull; Deducted from monthly net payable
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdvModalEmp(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold px-2 py-1"
              >
                ✕
              </button>
            </div>

            {/* 24-Hour Non-Blocking Duplicate Warning Banner */}
            {(() => {
              const recent24h = getRecent24hAdvances(advModalEmp.id);
              if (recent24h.length === 0) return null;
              return (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-1.5">
                  <div className="flex items-center gap-1.5 text-amber-800 font-bold text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>Recent Advance Recorded (Last 24 Hours)</span>
                  </div>
                  <div className="space-y-1">
                    {recent24h.map((adv) => {
                      const { dateStr, timeStr } = formatSLDateTime(adv.recordedAt);
                      const recorder =
                        adv.createdUserId === 'usr-hr-001'
                          ? 'HR Manager'
                          : adv.createdUserId === 'usr-ceo-001'
                          ? 'CEO'
                          : `${adv.employeeName || advModalEmp.fullName} (Employee)`;
                      return (
                        <p key={adv.id} className="text-[11px] text-amber-900 leading-snug">
                          <strong>{recorder}</strong> already updated an advance payment of{' '}
                          <strong>Rs. {adv.amount.toLocaleString()}</strong> for{' '}
                          <strong>{dateStr}</strong> at <strong>{timeStr}</strong>.
                        </p>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-amber-700">
                    This notice stays for 1 day to help avoid duplicate entries. You can still submit below if another advance or early salary payment was given today.
                  </p>
                </div>
              );
            })()}

            {mgmtAdvError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
                {mgmtAdvError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Advance / Early Salary Amount (LKR) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={mgmtAdvAmount}
                  onChange={(e) => setMgmtAdvAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-bold text-slate-800 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Description <span className="font-normal text-slate-400">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={mgmtAdvDesc}
                  onChange={(e) => setMgmtAdvDesc(e.target.value)}
                  placeholder="e.g., Early salary payment, Mid-month advance"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-xs font-medium text-slate-800 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdvModalEmp(null)}
                className="py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 bg-slate-100 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mgmtAdvSaving}
                onClick={async () => {
                  setMgmtAdvError(null);
                  const numAmount = Number(mgmtAdvAmount);
                  if (!mgmtAdvAmount || Number.isNaN(numAmount) || numAmount <= 0) {
                    setMgmtAdvError('Please enter a valid advance amount greater than 0.');
                    return;
                  }
                  if (!onAddAdvance) return;
                  setMgmtAdvSaving(true);
                  try {
                    const nowIso = new Date().toISOString();
                    const slNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
                    const slMonth = `${slNow.getUTCFullYear()}-${(slNow.getUTCMonth() + 1)
                      .toString()
                      .padStart(2, '0')}`;
                    await onAddAdvance({
                      id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      employeeId: advModalEmp.id,
                      employeeName: advModalEmp.fullName,
                      employeeCode: advModalEmp.employeeCode,
                      amount: numAmount,
                      description: mgmtAdvDesc.trim(),
                      recordedAt: nowIso,
                      workMonth: slMonth,
                      createdUserId: currentRole === 'CEO' ? 'usr-ceo-001' : 'usr-hr-001',
                      createdAt: nowIso,
                    });
                    const { dateStr, timeStr } = formatSLDateTime(nowIso);
                    pushMgmtNotification(
                      'Advance Payment Recorded',
                      `Recorded Rs. ${numAmount.toLocaleString()} advance payment for ${advModalEmp.fullName} on ${dateStr} at ${timeStr}.`,
                      'success'
                    );
                    setAdvModalEmp(null);
                    setMgmtAdvAmount('');
                    setMgmtAdvDesc('');
                  } catch (err) {
                    setMgmtAdvError(err instanceof Error ? err.message : 'Failed to save advance payment.');
                  } finally {
                    setMgmtAdvSaving(false);
                  }
                }}
                className="py-2.5 rounded-xl font-bold text-white bg-amber-600 hover:bg-amber-700 text-xs disabled:opacity-60"
              >
                {mgmtAdvSaving ? 'Saving...' : 'Record Advance'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
