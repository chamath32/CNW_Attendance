-- CNW Workforce — Clean Reset of Attendance Records & Old Employee Test Data
-- STRICTLY PRESERVES: HR_MANAGER, CEO (Owner), SYSTEM_ADMIN accounts, and Construction Sites
-- KEEPS ONLY 2 CLEAN TESTING EMPLOYEE ACCOUNTS: Kamal Perera & Nimal Silva

-- 1. Remove all attendance, payroll, and employee-linked child records (FK-safe order)
DELETE FROM payroll_approvals;
DELETE FROM monthly_payroll;
DELETE FROM daily_payroll;
DELETE FROM attendance_corrections;
DELETE FROM attendance_events;
DELETE FROM rate_history;
DELETE FROM devices;
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'EMPLOYEE');

-- 2. Remove all employee records and employee user accounts ONLY
-- (Management accounts HR_MANAGER, CEO, SYSTEM_ADMIN are strictly preserved!)
DELETE FROM employees;
DELETE FROM users WHERE role = 'EMPLOYEE';

-- 3. Seed 2 Clean Testing Employee Accounts

-- Testing Account 1: Kamal Perera (username: kamal, password: 1234)
INSERT INTO users (id, username, password_hash, role, full_name, email, phone, is_active)
VALUES (
    'usr-emp-001',
    'kamal',
    '1234',
    'EMPLOYEE',
    'Kamal Perera',
    'kamal@cnwengineering.lk',
    '+94771234567',
    1
);

INSERT INTO employees (id, user_id, employee_code, full_name, calling_name, nic_number, phone, designation, current_daily_rate, current_ot_rate, is_active)
VALUES (
    'emp-001',
    'usr-emp-001',
    'CNW-E001',
    'Kamal Perera',
    'Kamal',
    '198512345678',
    '+94771234567',
    'Senior Mason',
    2000.0,
    300.0,
    1
);

INSERT INTO rate_history (id, employee_id, daily_rate, ot_rate, effective_from, changed_by_user_id, reason)
VALUES (
    'rate-emp-001-init',
    'emp-001',
    2000.0,
    300.0,
    '2026-12-01',
    'usr-hr-001',
    'Clean test account setup'
);

-- Testing Account 2: Nimal Silva (username: nimal, password: 1234)
INSERT INTO users (id, username, password_hash, role, full_name, email, phone, is_active)
VALUES (
    'usr-emp-002',
    'nimal',
    '1234',
    'EMPLOYEE',
    'Nimal Silva',
    'nimal@cnwengineering.lk',
    '+94772345678',
    1
);

INSERT INTO employees (id, user_id, employee_code, full_name, calling_name, nic_number, phone, designation, current_daily_rate, current_ot_rate, is_active)
VALUES (
    'emp-002',
    'usr-emp-002',
    'CNW-E002',
    'Nimal Silva',
    'Nimal',
    '199012345678',
    '+94772345678',
    'Electrician',
    2500.0,
    350.0,
    1
);

INSERT INTO rate_history (id, employee_id, daily_rate, ot_rate, effective_from, changed_by_user_id, reason)
VALUES (
    'rate-emp-002-init',
    'emp-002',
    2500.0,
    350.0,
    '2026-12-01',
    'usr-hr-001',
    'Clean test account setup'
);
