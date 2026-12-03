import React, { useState } from 'react';
import { User, Employee } from '../types';
import { Lock, User as UserIcon, LogIn, AlertCircle, ShieldCheck } from 'lucide-react';
import { apiLogin } from '../lib/api';

interface LoginPageProps {
  onLoginSuccess: (user: User) => void;
  onEmployeeSynced?: (employee: Employee) => void;
}

// Seed Users for Authentication (Offline/Fallback Management Accounts)
export const SYSTEM_USERS: (User & { passwordHash: string })[] = [
  {
    id: 'usr-hr-001',
    username: 'hrmanager',
    passwordHash: 'hr123',
    role: 'HR_MANAGER',
    fullName: 'CNW HR Manager',
    email: 'cnweng.hr@gmail.com',
    phone: '+94770000003',
    isActive: true,
  },
  {
    id: 'usr-ceo-001',
    username: 'ceo',
    passwordHash: 'ceo123',
    role: 'CEO',
    fullName: 'Mr. Jayantha Weerathunga',
    email: 'ceo@cnwengineering.lk',
    phone: '+94770000002',
    isActive: true,
  },
  {
    id: 'usr-admin-001',
    username: 'admin',
    passwordHash: 'admin123',
    role: 'SYSTEM_ADMIN',
    fullName: 'System Administrator',
    email: 'admin@cnwengineering.lk',
    phone: '+94770000001',
    isActive: true,
  },
];

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, onEmployeeSynced }) => {
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      // 1. Authenticate against Cloudflare D1 Backend (Primary Source of Truth)
      const backendResult = await apiLogin(username.trim(), password);
      if (backendResult) {
        if (rememberMe) {
          localStorage.setItem('cnw_active_session', JSON.stringify(backendResult.user));
        } else {
          sessionStorage.setItem('cnw_active_session', JSON.stringify(backendResult.user));
        }

        if (backendResult.employee) {
          // Cache exact D1 employee profile locally
          const existing: Employee[] = JSON.parse(localStorage.getItem('cnw_employees_list') || '[]');
          const idx = existing.findIndex((emp) => emp.id === backendResult.employee!.id);
          if (idx >= 0) existing[idx] = backendResult.employee;
          else existing.push(backendResult.employee);
          localStorage.setItem('cnw_employees_list', JSON.stringify(existing));

          if (onEmployeeSynced) {
            onEmployeeSynced(backendResult.employee);
          }
        }

        onLoginSuccess(backendResult.user);
        return;
      }

      // 2. Fallback to local / seed users (only when offline / local dev without Worker)
      const customPasswords: Record<string, string> = JSON.parse(
        localStorage.getItem('cnw_custom_passwords') || '{}'
      );
      const registeredUsers: (User & { passwordHash: string })[] = JSON.parse(
        localStorage.getItem('cnw_registered_users') || '[]'
      );
      const allUsers = [...SYSTEM_USERS, ...registeredUsers].map((u) => {
        const lower = u.username.toLowerCase();
        if (customPasswords[lower]) {
          return { ...u, passwordHash: customPasswords[lower] };
        }
        return u;
      });

      const user = allUsers.find(
        (u) => u.username.toLowerCase() === username.trim().toLowerCase() && u.passwordHash === password
      );

      if (!user) {
        setError('Invalid username or password. Please check your credentials.');
        return;
      }

      if (!user.isActive) {
        setError('This account has been deactivated. Please contact HR.');
        return;
      }

      if (rememberMe) {
        localStorage.setItem('cnw_active_session', JSON.stringify(user));
      } else {
        sessionStorage.setItem('cnw_active_session', JSON.stringify(user));
      }

      onLoginSuccess(user);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#02353C] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        {/* Top Brand Banner with Company Logo in White Background */}
        <div className="bg-[#02353C] p-6 text-center text-white relative">
          <div className="w-20 h-20 mx-auto mb-2 bg-white rounded-2xl p-2 shadow-lg flex items-center justify-center overflow-hidden border border-white/20">
            <img src="/cnw-logo.jpg" alt="CNW Logo" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-xl font-black tracking-tight text-white">CNW WORKFORCE</h1>
          <p className="text-xs text-[#C1F6ED] font-semibold mt-0.5">CNW Engineering (Pvt) Ltd</p>
          <p className="sinhala-text text-[11px] text-slate-300 mt-0.5">සේවා නියුක්තිකයන්ගේ පැමිණීමේ පද්ධතිය</p>
        </div>

        {/* SIGN IN FORM ONLY (Employee registration is restricted to HR Manager) */}
        <form onSubmit={handleLoginSubmit} className="p-6 md:p-8 space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
              <UserIcon className="w-3.5 h-3.5 text-[#2EAF7D]" /> Username / පරිශීලක නාමය
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username given by HR"
              className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#2EAF7D]" /> Password / මුරපදය
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2EAF7D]"
            />
          </div>

          {/* Remember me (automatic future login) */}
          <div className="flex items-center justify-between text-xs pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded text-[#2EAF7D] focus:ring-[#2EAF7D]"
              />
              <span>Remember me on this phone</span>
            </label>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-700 text-xs font-bold">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-4 bg-[#02353C] hover:bg-[#03444d] active:bg-[#045967] text-white font-extrabold rounded-2xl flex items-center justify-center gap-2 shadow-lg transition-all disabled:opacity-60"
          >
            <LogIn className="w-5 h-5 text-[#3FD0C9]" />
            <span>{isLoading ? 'Signing In...' : 'Sign In / ඇතුල් වන්න'}</span>
          </button>

          <div className="pt-3 border-t border-slate-100 flex items-start gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#2EAF7D] shrink-0 mt-0.5" />
            <p>
              Employee accounts are managed by <strong>HR</strong>. Please contact your HR Manager to receive your username and password.
            </p>
          </div>
        </form>
      </div>
    </div>
  );
};
