import { useState, useEffect } from 'react';
import { User, Employee, Site, AttendanceEvent, SalaryAdvance, PettyCashRecord, RateHistoryRecord } from './types';
import { EmployeeDashboard } from './components/EmployeeDashboard';
import { ManagementDashboard } from './components/ManagementDashboard';
import { LoginPage } from './components/LoginPage';
import {
  apiFetchAttendance,
  apiRecordAttendance,
  apiUpdateAttendance,
  apiDeleteAttendance,
  apiFetchEmployees,
  apiFetchSites,
  apiCreateEmployee,
  apiUpdateEmployee,
  apiDeleteEmployee,
  apiCreateSite,
  apiUpdateSite,
  apiDeleteSite,
  apiFetchAdvances,
  apiRecordAdvance,
  apiFetchPettyCash,
  apiRecordPettyCash,
  apiFetchRateHistory,
  apiAddRateHistory,
  apiDeleteRateHistory,
  getLocalAttendanceEvents,
  saveLocalAttendanceEvents,
  getLocalAdvances,
  getLocalPettyCash,
  getLocalRateHistory,
} from './lib/api';
import { LogOut, KeyRound } from 'lucide-react';
import { ChangePasswordModal } from './components/ChangePasswordModal';

// Initial Empty Employees list (strictly managed via Sign-Up & HR Manager)
const INITIAL_EMPLOYEES: Employee[] = [];

const INITIAL_SITES: Site[] = [
  {
    id: 'site-001',
    siteCode: 'CNW-S01',
    name: 'Colombo High-Rise (Site A)',
    location: 'Colombo 03',
    isActive: true,
  },
  {
    id: 'site-002',
    siteCode: 'CNW-S02',
    name: 'Kandy Commercial Plaza (Site B)',
    location: 'Kandy City',
    isActive: true,
  },
  {
    id: 'site-003',
    siteCode: 'CNW-S03',
    name: 'Gampaha Residential Complex',
    location: 'Gampaha',
    isActive: true,
  },
];

export function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [employees, setEmployees] = useState<Employee[]>(() => {
    try {
      const saved = localStorage.getItem('cnw_employees_list');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_EMPLOYEES;
  });
  const [sites, setSites] = useState<Site[]>(() => {
    try {
      const saved = localStorage.getItem('cnw_sites_list');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_SITES;
  });
  // Start with locally stored events or empty array - NO hardcoded dummy events
  const [attendanceEvents, setAttendanceEvents] = useState<AttendanceEvent[]>(() => getLocalAttendanceEvents());
  const [advances, setAdvances] = useState<SalaryAdvance[]>(() => getLocalAdvances());
  const [pettyCashRecords, setPettyCashRecords] = useState<PettyCashRecord[]>(() => getLocalPettyCash());
  const [rateHistory, setRateHistory] = useState<RateHistoryRecord[]>(() => getLocalRateHistory());

  // Restore authenticated session and sync attendance, employees, and sites on mount
  useEffect(() => {
    const saved = localStorage.getItem('cnw_active_session') || sessionStorage.getItem('cnw_active_session');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id && parsed.role) {
          setCurrentUser(parsed);
        }
      } catch {
        localStorage.removeItem('cnw_active_session');
      }
    }

    // Load attendance events from Cloudflare D1 / API (always sync even if empty)
    apiFetchAttendance().then((events) => {
      setAttendanceEvents(events);
    });

    // Load employees from Cloudflare D1 / API (always sync from DB source of truth)
    apiFetchEmployees().then((apiEmps) => {
      if (apiEmps !== null) {
        setEmployees(apiEmps);
        localStorage.setItem('cnw_employees_list', JSON.stringify(apiEmps));
      }
    });

    // Load sites from Cloudflare D1 / API
    apiFetchSites().then((apiSites) => {
      if (apiSites !== null && apiSites.length > 0) {
        setSites(apiSites);
        localStorage.setItem('cnw_sites_list', JSON.stringify(apiSites));
      }
    });

    // Load salary advances, petty cash, and rate history from Cloudflare D1 / API
    apiFetchAdvances().then((list) => setAdvances(list));
    apiFetchPettyCash().then((list) => setPettyCashRecords(list));
    apiFetchRateHistory().then((list) => setRateHistory(list));
  }, []);

  // Live real-time sync every 30s & on app focus/resume so notifications fire without manual refresh
  useEffect(() => {
    if (!currentUser) return;
    const syncLive = () => {
      if (!navigator.onLine) return;
      apiFetchAdvances().then((list) => setAdvances(list)).catch(() => {});
      apiFetchPettyCash().then((list) => setPettyCashRecords(list)).catch(() => {});
    };
    const interval = window.setInterval(syncLive, 30000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncLive();
    };
    window.addEventListener('focus', syncLive);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncLive);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [currentUser]);

  const handleLogout = () => {
    localStorage.removeItem('cnw_active_session');
    sessionStorage.removeItem('cnw_active_session');
    setCurrentUser(null);
  };

  const handleAddEvent = async (event: AttendanceEvent) => {
    // 1. Immediately update UI state
    setAttendanceEvents((prev) => [...prev, event]);
    // 2. Persist to Cloudflare Worker D1 and Google Sheet
    const emp = employees.find((e) => e.id === event.employeeId);
    const site = sites.find((s) => s.id === event.siteId);
    await apiRecordAttendance(
      event,
      emp?.fullName || event.employeeName,
      site?.name || event.siteName,
      emp?.currentDailyRate,
      emp?.currentOtRate
    );
  };

  const handleCorrectOff = async (sessionGroupId: string, newOffDate: string, newOffTime: string, reason: string) => {
    const newEffectiveISO = new Date(`${newOffDate}T${newOffTime}:00+05:30`).toISOString();

    let targetEvent: AttendanceEvent | null = null;
    const updated = attendanceEvents.map((e) => {
      if (e.sessionGroupId === sessionGroupId && e.eventType === 'OFF') {
        targetEvent = {
          ...e,
          effectiveEventTime: newEffectiveISO,
          wasTimeAdjusted: true,
          adjustmentReason: reason,
        };
        return targetEvent;
      }
      return e;
    });

    setAttendanceEvents(updated);
    saveLocalAttendanceEvents(updated);
    if (targetEvent) {
      const finalTarget: AttendanceEvent = targetEvent;
      const emp = employees.find((e) => e.id === finalTarget.employeeId);
      const site = sites.find((s) => s.id === finalTarget.siteId);
      await apiRecordAttendance(
        finalTarget,
        emp?.fullName || finalTarget.employeeName,
        site?.name || finalTarget.siteName,
        emp?.currentDailyRate,
        emp?.currentOtRate
      );
    }
  };

  // Upsert employee in local state (used when syncing from login)
  const handleUpsertLocalEmployee = (emp: Employee) => {
    setEmployees((prev) => {
      const idx = prev.findIndex((e) => e.id === emp.id);
      const updated = idx >= 0 ? prev.map((e, i) => (i === idx ? emp : e)) : [...prev, emp];
      localStorage.setItem('cnw_employees_list', JSON.stringify(updated));
      return updated;
    });
  };

  // CRUD for Employees (HR Manager Only -> D1 + Google Sheets)
  const handleAddEmployee = async (emp: Employee, password: string): Promise<{ success: boolean; error?: string }> => {
    const res = await apiCreateEmployee(emp, password);
    if (!res.success) {
      return res;
    }
    const savedEmp = res.employee || emp;
    handleUpsertLocalEmployee(savedEmp);
    return { success: true };
  };

  const handleUpdateEmployee = async (
    emp: Employee,
    previousFullName?: string,
    newPassword?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await apiUpdateEmployee(emp, previousFullName, newPassword);
    if (res.success) {
      handleUpsertLocalEmployee(emp);
    }
    return res;
  };

  const handleDeleteEmployee = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (target) {
      await apiDeleteEmployee(target);
    }
    setEmployees((prev) => {
      const updated = prev.filter((e) => e.id !== empId);
      localStorage.setItem('cnw_employees_list', JSON.stringify(updated));
      return updated;
    });
  };

  // CRUD for Sites (HR Manager Only -> D1)
  const handleAddSite = async (site: Site) => {
    await apiCreateSite(site);
    setSites((prev) => {
      const updated = [...prev, site];
      localStorage.setItem('cnw_sites_list', JSON.stringify(updated));
      return updated;
    });
  };
  const handleUpdateSite = async (site: Site) => {
    await apiUpdateSite(site);
    setSites((prev) => {
      const updated = prev.map((s) => (s.id === site.id ? site : s));
      localStorage.setItem('cnw_sites_list', JSON.stringify(updated));
      return updated;
    });
  };
  const handleDeleteSite = async (siteId: string) => {
    await apiDeleteSite(siteId);
    setSites((prev) => {
      const updated = prev.filter((s) => s.id !== siteId);
      localStorage.setItem('cnw_sites_list', JSON.stringify(updated));
      return updated;
    });
  };

  const handleAddAdvance = async (advance: SalaryAdvance) => {
    setAdvances((prev) => [advance, ...prev]);
    await apiRecordAdvance(advance);
  };

  const handleAddPettyCash = async (record: PettyCashRecord) => {
    setPettyCashRecords((prev) => [...prev, record]);
    await apiRecordPettyCash(record);
  };

  // HR Manager & CEO: Schedule Date-Range / Project-Period Salary & OT Rates
  const handleAddRateHistory = async (record: RateHistoryRecord) => {
    setRateHistory((prev) => [record, ...prev]);
    await apiAddRateHistory(record);
    // If open-ended "Onward" starting today or earlier, also refresh employee's current displayed rate
    const todaySL = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
    if (!record.effectiveTo && record.effectiveFrom <= todaySL) {
      setEmployees((prev) => {
        const updated = prev.map((e) =>
          e.id === record.employeeId
            ? { ...e, currentDailyRate: record.dailyRate, currentOtRate: record.otRate }
            : e
        );
        localStorage.setItem('cnw_employees_list', JSON.stringify(updated));
        return updated;
      });
    }
  };

  const handleDeleteRateHistory = async (rateId: string) => {
    setRateHistory((prev) => prev.filter((r) => r.id !== rateId));
    await apiDeleteRateHistory(rateId);
  };

  // HR Manager: Manually Edit or Delete any Attendance Record
  const handleUpdateAttendanceEvent = async (updatedEvent: AttendanceEvent) => {
    setAttendanceEvents((prev) => prev.map((e) => (e.id === updatedEvent.id ? updatedEvent : e)));
    const emp = employees.find((e) => e.id === updatedEvent.employeeId);
    const site = sites.find((s) => s.id === updatedEvent.siteId);
    await apiUpdateAttendance(
      updatedEvent,
      emp?.fullName || updatedEvent.employeeName,
      site?.name || updatedEvent.siteName,
      emp?.currentDailyRate,
      emp?.currentOtRate
    );
  };

  const handleDeleteAttendanceEvent = async (eventId: string) => {
    const target = attendanceEvents.find((e) => e.id === eventId);
    setAttendanceEvents((prev) => prev.filter((e) => e.id !== eventId));
    if (target) {
      const emp = employees.find((e) => e.id === target.employeeId);
      await apiDeleteAttendance(
        target,
        emp?.fullName || target.employeeName,
        emp?.currentDailyRate,
        emp?.currentOtRate
      );
    }
  };

  // If not logged in, show Login Screen
  if (!currentUser) {
    return (
      <LoginPage
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          // Refresh latest data from D1 immediately after login
          apiFetchEmployees().then((apiEmps) => {
            if (apiEmps !== null) {
              setEmployees(apiEmps);
              localStorage.setItem('cnw_employees_list', JSON.stringify(apiEmps));
            }
          });
          apiFetchAttendance().then((events) => {
            setAttendanceEvents(events);
          });
          apiFetchAdvances().then((list) => setAdvances(list));
          apiFetchPettyCash().then((list) => setPettyCashRecords(list));
          apiFetchRateHistory().then((list) => setRateHistory(list));
        }}
        onEmployeeSynced={(emp) => handleUpsertLocalEmployee(emp)}
      />
    );
  }

  // If logged in as an EMPLOYEE:
  // Render ONLY EmployeeDashboard. Strict role boundary: NO HR/CEO/Admin views or switcher!
  if (currentUser.role === 'EMPLOYEE') {
    const matchedEmployee =
      employees.find((e) => e.userId === currentUser.id) ||
      employees.find(
        (e) =>
          Boolean(e.fullName) &&
          Boolean(currentUser.fullName) &&
          e.fullName.trim().toLowerCase() === currentUser.fullName.trim().toLowerCase()
      ) ||
      employees.find(
        (e) =>
          Boolean(e.callingName) &&
          Boolean(currentUser.username) &&
          e.callingName.trim().toLowerCase() === currentUser.username.trim().toLowerCase()
      );

    const activeEmployee: Employee = matchedEmployee || {
      id: `emp-${currentUser.id}`,
      userId: currentUser.id,
      employeeCode: `CNW-E${currentUser.id.slice(-3)}`,
      fullName: currentUser.fullName || currentUser.username,
      callingName: (currentUser.fullName || currentUser.username).split(' ')[0],
      designation: 'Site Worker',
      currentDailyRate: 2000,
      currentOtRate: 300,
      isActive: true,
    };

    return (
      <EmployeeDashboard
        employee={activeEmployee}
        sites={sites}
        events={attendanceEvents}
        advances={advances}
        pettyCashRecords={pettyCashRecords}
        onAddEvent={handleAddEvent}
        onCorrectOff={handleCorrectOff}
        onAddAdvance={handleAddAdvance}
        onAddPettyCash={handleAddPettyCash}
        onLogout={handleLogout}
      />
    );
  }

  // For HR Manager, CEO, or System Administrator:
  const isExecTheme = currentUser.role === 'HR_MANAGER' || currentUser.role === 'CEO';
  return (
    <div className={`min-h-screen flex flex-col ${isExecTheme ? 'bg-white' : 'bg-[#02353C]'}`}>
      {/* Top Management Info Bar */}
      <div
        className={`relative z-20 ${
          isExecTheme ? 'cnw-glass-topbar' : 'bg-[#012227] border-b border-white/10'
        } text-white px-4 py-2 flex flex-wrap items-center justify-between text-xs gap-2`}
      >
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#3FD0C9]" />
          <span className="font-extrabold text-[#C1F6ED] tracking-wide">CNW WORKFORCE</span>
          <span className="text-slate-400">
            &bull; Signed in as: <strong className="text-white">{currentUser.fullName}</strong> ({currentUser.role})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsChangePasswordOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1 bg-white/10 hover:bg-white/20 text-[#C1F6ED] rounded-lg text-xs font-semibold transition-colors"
            title="Change your account password"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Change Password</span>
          </button>

          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1 bg-white/10 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 rounded-lg text-xs font-semibold transition-colors"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Management Portal */}
      <div className="flex-1 flex flex-col">
        <ManagementDashboard
          currentRole={currentUser.role}
          employees={employees}
          sites={sites}
          attendanceEvents={attendanceEvents}
          advances={advances}
          pettyCashRecords={pettyCashRecords}
          rateHistory={rateHistory}
          onAddAdvance={handleAddAdvance}
          onAddRateHistory={handleAddRateHistory}
          onDeleteRateHistory={handleDeleteRateHistory}
          onAddEmployee={handleAddEmployee}
          onUpdateEmployee={handleUpdateEmployee}
          onDeleteEmployee={handleDeleteEmployee}
          onAddSite={handleAddSite}
          onUpdateSite={handleUpdateSite}
          onDeleteSite={handleDeleteSite}
          onAddAttendanceEvent={handleAddEvent}
          onUpdateAttendanceEvent={handleUpdateAttendanceEvent}
          onDeleteAttendanceEvent={handleDeleteAttendanceEvent}
          onChangePassword={() => setIsChangePasswordOpen(true)}
          onLogout={handleLogout}
        />
      </div>

      {/* Change Password Modal */}
      {currentUser && (
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          currentUser={currentUser}
          onClose={() => setIsChangePasswordOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
