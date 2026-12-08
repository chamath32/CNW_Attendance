-- CNW Workforce Management System
-- Cloudflare D1 Database Schema Migration 0003
-- Adds Salary Advances (deducted from monthly salary) and Petty Cash (company expenses, NOT deducted from salary)

-- 14. Salary Advances Table (Deducted from employee's final monthly salary)
CREATE TABLE IF NOT EXISTS salary_advances (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    amount REAL NOT NULL CHECK (amount > 0),
    description TEXT,                                  -- Optional description
    recorded_at TEXT NOT NULL,                         -- Auto-recorded ISO timestamp
    work_month TEXT NOT NULL,                          -- YYYY-MM (Asia/Colombo)
    created_by_user_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

CREATE INDEX IF NOT EXISTS idx_advances_emp_month ON salary_advances(employee_id, work_month);
CREATE INDEX IF NOT EXISTS idx_advances_month ON salary_advances(work_month);

-- 15. Petty Cash Records Table (Company expenses — NOT deducted from employee salary)
CREATE TABLE IF NOT EXISTS petty_cash_records (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    record_type TEXT NOT NULL CHECK (record_type IN ('RECEIVED', 'SPENT')),
    amount REAL NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL,                         -- Mandatory reason for received/spent
    recorded_at TEXT NOT NULL,                         -- Auto-recorded ISO timestamp
    work_month TEXT NOT NULL,                          -- YYYY-MM (Asia/Colombo)
    created_by_user_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

CREATE INDEX IF NOT EXISTS idx_petty_cash_emp_month ON petty_cash_records(employee_id, work_month);
CREATE INDEX IF NOT EXISTS idx_petty_cash_month ON petty_cash_records(work_month);
