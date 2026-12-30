/**
 * Cloudflare Worker API for CNW Workforce
 * Backed by Cloudflare D1 (SQL / SQLite)
 */
import { sendWebPush, PushSubscriptionRecord, WebPushPayload } from './web-push';

export interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  run<T = unknown>(): Promise<{ success: boolean; results?: T[]; error?: string }>;
  all<T = unknown>(): Promise<{ results: T[] }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  dump(): Promise<ArrayBuffer>;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<{ results: T[] }>>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface Env {
  DB: D1Database;
  ENVIRONMENT: string;
  TIMEZONE: string;
  UNPAID_BREAK_MINUTES: string;
  NORMAL_WORK_HOURS: string;
  COMPANY_EMAIL?: string;
  GOOGLE_SHEET_WEBHOOK_URL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
}

function formatSLShort(iso: string): { dateStr: string; timeStr: string } {
  const sl = new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000);
  const dd = sl.getUTCDate().toString().padStart(2, '0');
  const mm = (sl.getUTCMonth() + 1).toString().padStart(2, '0');
  const yy = sl.getUTCFullYear().toString().slice(-2);
  const hh = sl.getUTCHours().toString().padStart(2, '0');
  const mi = sl.getUTCMinutes().toString().padStart(2, '0');
  return { dateStr: `${dd}/${mm}/${yy}`, timeStr: `${hh}:${mi}` };
}

async function dispatchWebPush(
  env: Env,
  subs: PushSubscriptionRecord[],
  payload: WebPushPayload
): Promise<void> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK || subs.length === 0) return;
  const subject = `mailto:${env.COMPANY_EMAIL || 'cnweng.hr@gmail.com'}`;
  await Promise.allSettled(
    subs.map(async (sub) => {
      const res = await sendWebPush(sub, payload, env.VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_JWK!, subject);
      if (res.expired) {
        try {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
        } catch {
          // ignore cleanup error
        }
      }
    })
  );
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx?: { waitUntil: (promise: Promise<unknown>) => void }
  ): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // 0. Static assets serving for SPA (HTML, CSS, JS, Images, Manifest)
    if (!path.startsWith('/api')) {
      if (env.ASSETS) {
        let res = await env.ASSETS.fetch(request);
        // Fallback to index.html for client-side SPA routing if asset not found directly
        if (res.status === 404) {
          const indexUrl = new URL('/', request.url);
          res = await env.ASSETS.fetch(new Request(indexUrl, request));
        }
        return res;
      }
    }

    // CORS Headers for API requests
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Device-Fingerprint',
      'Content-Type': 'application/json',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // 1. Health check & Settings
      if (path === '/api/health') {
        return new Response(
          JSON.stringify({
            status: 'ok',
            time: new Date().toISOString(),
            timezone: env.TIMEZONE || 'Asia/Colombo',
            company: 'CNW Engineering (Pvt) Ltd',
          }),
          { headers: corsHeaders }
        );
      }

      // 2. Sites API (GET, POST, PUT, DELETE)
      if (path === '/api/sites' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT id, site_code as siteCode, name, location, address, is_active as isActive FROM sites WHERE is_active = 1 ORDER BY name ASC'
        ).all();
        return new Response(JSON.stringify(results), { headers: corsHeaders });
      }

      if (path === '/api/sites' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();
        const id = body.id || `site-${Date.now()}`;
        let siteCode = (body.siteCode || `CNW-S${Date.now().toString().slice(-3)}`).trim();

        // Check if site_code already exists (active or soft-deleted)
        const existingCode: any = await env.DB.prepare(
          'SELECT id, is_active FROM sites WHERE LOWER(site_code) = LOWER(?)'
        ).bind(siteCode).first();

        if (existingCode) {
          if (!existingCode.is_active) {
            // Free up the code from the previously soft-deleted site
            await env.DB.prepare(
              'UPDATE sites SET site_code = ? WHERE id = ?'
            ).bind(`${siteCode}-arch-${Date.now()}`, existingCode.id).run();
          } else {
            // Active site already uses this code -> make new code unique
            siteCode = `${siteCode}-${Date.now().toString().slice(-3)}`;
          }
        }

        await env.DB.prepare(
          `INSERT INTO sites (id, site_code, name, location, address, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        ).bind(
          id,
          siteCode,
          body.name.trim(),
          body.location.trim(),
          body.address ? body.address.trim() : null,
          serverTime,
          serverTime
        ).run();

        return new Response(
          JSON.stringify({
            success: true,
            id,
            site: {
              id,
              siteCode,
              name: body.name.trim(),
              location: body.location.trim(),
              address: body.address ? body.address.trim() : undefined,
              isActive: true,
            },
          }),
          { status: 201, headers: corsHeaders }
        );
      }

      if (path.startsWith('/api/sites/') && request.method === 'PUT') {
        const siteId = path.replace('/api/sites/', '');
        const body: any = await request.json();
        const serverTime = new Date().toISOString();
        await env.DB.prepare(
          `UPDATE sites SET site_code = ?, name = ?, location = ?, address = ?, updated_at = ? WHERE id = ?`
        ).bind(
          body.siteCode,
          body.name,
          body.location,
          body.address || null,
          serverTime,
          siteId
        ).run();
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (path.startsWith('/api/sites/') && request.method === 'DELETE') {
        const siteId = path.replace('/api/sites/', '');
        const serverTime = new Date().toISOString();
        // Free up site_code upon soft-delete so future sites can reuse codes cleanly
        await env.DB.prepare(
          "UPDATE sites SET is_active = 0, site_code = site_code || '-del-' || ?, updated_at = ? WHERE id = ?"
        ).bind(Date.now().toString(), serverTime, siteId).run();
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      // 3. Employees API (HR Manager CRUD + Read for CEO/Admin)
      if (path === '/api/employees' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT e.id, e.user_id as userId, u.username, e.employee_code as employeeCode,
                  e.full_name as fullName, e.calling_name as callingName, e.nic_number as nicNumber,
                  e.phone, e.designation, e.current_daily_rate as currentDailyRate,
                  e.current_ot_rate as currentOtRate, e.is_active as isActive
           FROM employees e
           LEFT JOIN users u ON u.id = e.user_id
           WHERE e.is_active = 1
           ORDER BY e.employee_code ASC`
        ).all();
        return new Response(JSON.stringify(results), { headers: corsHeaders });
      }

      if (path === '/api/employees' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();
        const username = (body.username || '').trim().toLowerCase();
        const password = (body.password || '').trim();

        if (!body.fullName || !body.callingName || !username || !password) {
          return new Response(
            JSON.stringify({ error: 'Full Name, Calling Name, Username, and Password are required.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        // Check duplicate username
        const existingUser = await env.DB.prepare(
          'SELECT id FROM users WHERE LOWER(username) = LOWER(?)'
        ).bind(username).first();

        if (existingUser) {
          return new Response(
            JSON.stringify({ error: `Username "${username}" is already taken. Please choose another username.` }),
            { status: 409, headers: corsHeaders }
          );
        }

        const userId = body.userId || `usr-emp-${Date.now()}`;
        const employeeId = body.id || body.employeeId || `emp-${Date.now()}`;
        const employeeCode = body.employeeCode || `CNW-E${Date.now().toString().slice(-3)}`;
        const dailyRate = Number(body.currentDailyRate ?? 2000);
        const otRate = Number(body.currentOtRate ?? 300);

        // 1. Insert into users table
        await env.DB.prepare(
          `INSERT INTO users (id, username, password_hash, role, full_name, phone, is_active, created_at, updated_at)
           VALUES (?, ?, ?, 'EMPLOYEE', ?, ?, 1, ?, ?)`
        ).bind(
          userId,
          username,
          password,
          body.fullName.trim(),
          body.phone || null,
          serverTime,
          serverTime
        ).run();

        // 2. Insert into employees table
        await env.DB.prepare(
          `INSERT INTO employees (id, user_id, employee_code, full_name, calling_name, phone, designation, current_daily_rate, current_ot_rate, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        ).bind(
          employeeId,
          userId,
          employeeCode,
          body.fullName.trim(),
          body.callingName.trim(),
          body.phone || null,
          body.designation || 'Site Worker',
          dailyRate,
          otRate,
          serverTime,
          serverTime
        ).run();

        // 3. Insert initial rate_history
        await env.DB.prepare(
          `INSERT OR IGNORE INTO rate_history (id, employee_id, daily_rate, ot_rate, effective_from, changed_by_user_id, reason, created_at)
           VALUES (?, ?, ?, ?, ?, 'usr-hr-001', 'Initial HR registration', ?)`
        ).bind(
          `rate-${employeeId}-init`,
          employeeId,
          dailyRate,
          otRate,
          serverTime.split('T')[0],
          serverTime
        ).run();

        return new Response(
          JSON.stringify({
            success: true,
            employee: {
              id: employeeId,
              userId,
              username,
              employeeCode,
              fullName: body.fullName.trim(),
              callingName: body.callingName.trim(),
              phone: body.phone || undefined,
              designation: body.designation || 'Site Worker',
              currentDailyRate: dailyRate,
              currentOtRate: otRate,
              isActive: true,
            },
          }),
          { status: 201, headers: corsHeaders }
        );
      }

      if (path.startsWith('/api/employees/') && request.method === 'PUT') {
        const employeeId = path.replace('/api/employees/', '');
        const body: any = await request.json();
        const serverTime = new Date().toISOString();

        const empRow: any = await env.DB.prepare(
          'SELECT user_id FROM employees WHERE id = ?'
        ).bind(employeeId).first();

        await env.DB.prepare(
          `UPDATE employees
           SET employee_code = ?, full_name = ?, calling_name = ?, phone = ?, designation = ?,
               current_daily_rate = ?, current_ot_rate = ?, updated_at = ?
           WHERE id = ?`
        ).bind(
          body.employeeCode,
          body.fullName,
          body.callingName,
          body.phone || null,
          body.designation || 'Site Worker',
          Number(body.currentDailyRate ?? 2000),
          Number(body.currentOtRate ?? 300),
          serverTime,
          employeeId
        ).run();

        if (empRow && empRow.user_id) {
          if (body.newPassword && body.newPassword.trim().length >= 3) {
            await env.DB.prepare(
              'UPDATE users SET full_name = ?, phone = ?, password_hash = ?, updated_at = ? WHERE id = ?'
            ).bind(body.fullName, body.phone || null, body.newPassword.trim(), serverTime, empRow.user_id).run();
          } else {
            await env.DB.prepare(
              'UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?'
            ).bind(body.fullName, body.phone || null, serverTime, empRow.user_id).run();
          }
        }

        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (path.startsWith('/api/employees/') && request.method === 'DELETE') {
        const employeeId = path.replace('/api/employees/', '');
        const serverTime = new Date().toISOString();

        const empRow: any = await env.DB.prepare(
          'SELECT user_id FROM employees WHERE id = ?'
        ).bind(employeeId).first();

        await env.DB.prepare(
          'UPDATE employees SET is_active = 0, updated_at = ? WHERE id = ?'
        ).bind(serverTime, employeeId).run();

        if (empRow && empRow.user_id) {
          await env.DB.prepare(
            'UPDATE users SET is_active = 0, updated_at = ? WHERE id = ?'
          ).bind(serverTime, empRow.user_id).run();
        }

        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      // 4. Attendance Events Stream API (Chronological ASC order)
      if (path === '/api/attendance' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT id, session_group_id, employee_id, site_id, event_type, device_timestamp, server_timestamp,
                  raw_populated_time, effective_event_time, was_time_adjusted, adjustment_reason, is_offline_created
           FROM attendance_events ORDER BY effective_event_time ASC LIMIT 500`
        ).all();
        return new Response(JSON.stringify(results), { headers: corsHeaders });
      }

      // 5. Record Attendance Event API (START, MOVE, OFF)
      if (path === '/api/attendance' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();

        // Check if event already exists (deduplication from offline sync)
        const existing = await env.DB.prepare(
          'SELECT id FROM attendance_events WHERE id = ?'
        ).bind(body.id).first();

        if (existing) {
          return new Response(
            JSON.stringify({ message: 'Event already recorded (deduplicated)', id: body.id }),
            { status: 200, headers: corsHeaders }
          );
        }

        // Insert append-only event into D1
        await env.DB.prepare(
          `INSERT INTO attendance_events (
            id, session_group_id, employee_id, site_id, event_type,
            device_timestamp, server_timestamp, is_offline_created, synced_at,
            raw_populated_time, effective_event_time, was_time_adjusted, adjustment_reason,
            created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          body.id,
          body.sessionGroupId,
          body.employeeId,
          body.siteId,
          body.eventType,
          body.deviceTimestamp,
          serverTime,
          body.isOfflineCreated ? 1 : 0,
          serverTime,
          body.rawPopulatedTime,
          body.effectiveEventTime,
          body.wasTimeAdjusted ? 1 : 0,
          body.adjustmentReason || null,
          body.createdUserId || body.employeeId || 'usr-system'
        ).run();

        // Dispatch to Google Sheet Webhook if configured
        if (env.GOOGLE_SHEET_WEBHOOK_URL) {
          fetch(env.GOOGLE_SHEET_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }).catch(() => {});
        }

        return new Response(
          JSON.stringify({ success: true, serverTimestamp: serverTime }),
          { status: 201, headers: corsHeaders }
        );
      }

      // 5b. HR Manager: Edit Attendance Event API
      if (path.startsWith('/api/attendance/') && request.method === 'PUT') {
        const eventId = path.replace('/api/attendance/', '');
        const body: any = await request.json();

        await env.DB.prepare(
          `UPDATE attendance_events
           SET event_type = ?, site_id = ?, effective_event_time = ?,
               was_time_adjusted = 1, adjustment_reason = ?
           WHERE id = ?`
        ).bind(
          body.eventType,
          body.siteId,
          body.effectiveEventTime,
          body.adjustmentReason || 'Edited by HR Manager',
          eventId
        ).run();

        return new Response(
          JSON.stringify({ success: true, id: eventId }),
          { status: 200, headers: corsHeaders }
        );
      }

      // 5c. HR Manager: Delete Attendance Event API
      if (path.startsWith('/api/attendance/') && request.method === 'DELETE') {
        const eventId = path.replace('/api/attendance/', '');

        // Remove any child correction rows referencing this event first
        await env.DB.prepare(
          'DELETE FROM attendance_corrections WHERE attendance_event_id = ?'
        ).bind(eventId).run();

        await env.DB.prepare(
          'DELETE FROM attendance_events WHERE id = ?'
        ).bind(eventId).run();

        return new Response(
          JSON.stringify({ success: true, deletedId: eventId }),
          { status: 200, headers: corsHeaders }
        );
      }

      // 6. Offline Batch Sync API (Synchronizes pending records accumulated on phone)
      if (path === '/api/attendance/sync' && request.method === 'POST') {
        const { events }: { events: any[] } = await request.json();
        const syncedIds: string[] = [];
        const serverTime = new Date().toISOString();

        for (const evt of events) {
          try {
            await env.DB.prepare(
              `INSERT OR IGNORE INTO attendance_events (
                id, session_group_id, employee_id, site_id, event_type,
                device_timestamp, server_timestamp, is_offline_created, synced_at,
                raw_populated_time, effective_event_time, was_time_adjusted, adjustment_reason,
                created_by_user_id
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`
            ).bind(
              evt.id,
              evt.sessionGroupId,
              evt.employeeId,
              evt.siteId,
              evt.eventType,
              evt.deviceTimestamp,
              serverTime,
              serverTime,
              evt.rawPopulatedTime,
              evt.effectiveEventTime,
              evt.wasTimeAdjusted ? 1 : 0,
              evt.adjustmentReason || null,
              evt.createdUserId || evt.employeeId || 'usr-system'
            ).run();
            syncedIds.push(evt.id);
          } catch {
            // Log sync error for individual event
          }
        }

        return new Response(
          JSON.stringify({ success: true, syncedCount: syncedIds.length, syncedIds }),
          { headers: corsHeaders }
        );
      }

      // 7. Public Employee Self-Registration Disabled (HR Manager Only)
      if (path === '/api/auth/register-employee' && request.method === 'POST') {
        return new Response(
          JSON.stringify({
            error: 'Self-registration is disabled. Only the HR Manager can register new employees.',
          }),
          { status: 403, headers: corsHeaders }
        );
      }

      // 8. Change Account Password API
      if (path === '/api/auth/change-password' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();

        if (!body.username || !body.newPassword) {
          return new Response(
            JSON.stringify({ error: 'Username and newPassword are required' }),
            { status: 400, headers: corsHeaders }
          );
        }

        await env.DB.prepare(
          'UPDATE users SET password_hash = ?, updated_at = ? WHERE LOWER(username) = LOWER(?)'
        ).bind(body.newPassword, serverTime, body.username.trim()).run();

        return new Response(
          JSON.stringify({ success: true, message: 'Password updated successfully' }),
          { status: 200, headers: corsHeaders }
        );
      }

      // 9. Login Authentication API
      if (path === '/api/auth/login' && request.method === 'POST') {
        const body: any = await request.json();
        const username = (body.username || '').trim().toLowerCase();
        const password = body.password || '';

        if (!username || !password) {
          return new Response(
            JSON.stringify({ error: 'Username and password are required' }),
            { status: 400, headers: corsHeaders }
          );
        }

        // Query user with joined employee profile from D1
        const userRow: any = await env.DB.prepare(
          `SELECT u.id as userId, u.username, u.password_hash as passwordHash, u.role,
                  u.full_name as fullName, u.phone, u.is_active as isActive,
                  e.id as employeeId, e.employee_code as employeeCode, e.calling_name as callingName,
                  e.designation, e.current_daily_rate as currentDailyRate, e.current_ot_rate as currentOtRate
           FROM users u
           LEFT JOIN employees e ON e.user_id = u.id
           WHERE LOWER(u.username) = ?`
        ).bind(username).first();

        if (!userRow) {
          return new Response(
            JSON.stringify({ error: 'Invalid username or password' }),
            { status: 401, headers: corsHeaders }
          );
        }

        // Match password (exact match or seeded pbkdf2:...:password format)
        const isMatch =
          userRow.passwordHash === password ||
          (typeof userRow.passwordHash === 'string' && userRow.passwordHash.endsWith(`:${password}`));

        if (!isMatch) {
          return new Response(
            JSON.stringify({ error: 'Invalid username or password' }),
            { status: 401, headers: corsHeaders }
          );
        }

        if (!userRow.isActive) {
          return new Response(
            JSON.stringify({ error: 'This account has been deactivated. Please contact HR.' }),
            { status: 403, headers: corsHeaders }
          );
        }

        const user = {
          id: userRow.userId,
          username: userRow.username,
          role: userRow.role,
          fullName: userRow.fullName,
          phone: userRow.phone,
          isActive: Boolean(userRow.isActive),
        };

        const employee = userRow.employeeId
          ? {
              id: userRow.employeeId,
              userId: userRow.userId,
              employeeCode: userRow.employeeCode,
              fullName: userRow.fullName,
              callingName: userRow.callingName || (userRow.fullName ? userRow.fullName.split(' ')[0] : userRow.username),
              designation: userRow.designation || 'Site Worker',
              currentDailyRate: userRow.currentDailyRate ?? 2000,
              currentOtRate: userRow.currentOtRate ?? 300,
              isActive: true,
            }
          : null;

        return new Response(
          JSON.stringify({ success: true, user, employee }),
          { status: 200, headers: corsHeaders }
        );
      }

      // 10. Salary Advances API (Deducted from Employee's Final Monthly Salary)
      if (path === '/api/advances' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT a.id, a.employee_id as employeeId, e.full_name as employeeName, e.employee_code as employeeCode,
                  a.amount, a.description, a.recorded_at as recordedAt, a.work_month as workMonth,
                  a.created_by_user_id as createdUserId, a.created_at as createdAt
           FROM salary_advances a
           LEFT JOIN employees e ON e.id = a.employee_id
           ORDER BY a.recorded_at DESC
           LIMIT 500`
        ).all();
        return new Response(JSON.stringify(results), { headers: corsHeaders });
      }

      if (path === '/api/advances' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();
        const amount = Number(body.amount);

        if (!body.employeeId || isNaN(amount) || amount <= 0) {
          return new Response(
            JSON.stringify({ error: 'Valid employeeId and positive amount are required.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        const id = body.id || `adv-${Date.now()}`;
        const recordedAt = body.recordedAt || serverTime;
        const workMonth = body.workMonth || recordedAt.slice(0, 7);

        await env.DB.prepare(
          `INSERT OR IGNORE INTO salary_advances (
            id, employee_id, amount, description, recorded_at, work_month, created_by_user_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id,
          body.employeeId,
          amount,
          body.description ? String(body.description).trim() : null,
          recordedAt,
          workMonth,
          body.createdUserId || body.employeeId,
          serverTime
        ).run();

        // Trigger real-time background Web Push notification (non-blocking)
        if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK) {
          const pushTask = (async () => {
            try {
              const { dateStr, timeStr } = formatSLShort(recordedAt);
              const createdBy = String(body.createdUserId || body.employeeId);
              const isMgmt = createdBy === 'usr-hr-001' || createdBy === 'usr-ceo-001';

              if (isMgmt) {
                const who = createdBy === 'usr-ceo-001' ? 'CEO' : 'HR Manager';
                const { results } = await env.DB.prepare(
                  'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE employee_id = ?'
                ).bind(body.employeeId).all<PushSubscriptionRecord>();
                await dispatchWebPush(env, results, {
                  title: `${who} Recorded Salary Advance`,
                  body: `${who} recorded an advance payment from your salary of Rs. ${amount.toLocaleString()} on ${dateStr} at ${timeStr}.`,
                  tag: `adv-${id}`,
                  url: '/',
                });
              } else {
                const empRow: any = await env.DB.prepare(
                  'SELECT full_name FROM employees WHERE id = ?'
                ).bind(body.employeeId).first();
                const empName = empRow?.full_name || body.employeeName || 'Employee';
                const { results } = await env.DB.prepare(
                  "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE role IN ('HR_MANAGER', 'CEO')"
                ).all<PushSubscriptionRecord>();
                await dispatchWebPush(env, results, {
                  title: `Salary Advance — ${empName}`,
                  body: `${empName} recorded a Rs. ${amount.toLocaleString()} salary advance on ${dateStr} at ${timeStr}.`,
                  tag: `adv-${id}`,
                  url: '/',
                });
              }
            } catch {
              // Push errors must never break advance recording
            }
          })();
          if (ctx?.waitUntil) ctx.waitUntil(pushTask);
        }

        return new Response(
          JSON.stringify({ success: true, id, recordedAt }),
          { status: 201, headers: corsHeaders }
        );
      }

      // 11. Petty Cash API (Company Expenses — NOT Deducted from Employee Salary)
      if (path === '/api/petty-cash' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT p.id, p.employee_id as employeeId, e.full_name as employeeName, e.employee_code as employeeCode,
                  p.record_type as recordType, p.amount, p.description, p.recorded_at as recordedAt,
                  p.work_month as workMonth, p.created_by_user_id as createdUserId, p.created_at as createdAt
           FROM petty_cash_records p
           LEFT JOIN employees e ON e.id = p.employee_id
           ORDER BY p.recorded_at ASC
           LIMIT 1000`
        ).all();
        return new Response(JSON.stringify(results), { headers: corsHeaders });
      }

      if (path === '/api/petty-cash' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();
        const amount = Number(body.amount);
        const recordType = (body.recordType || '').toUpperCase();
        const description = (body.description || '').trim();

        if (!body.employeeId || isNaN(amount) || amount <= 0) {
          return new Response(
            JSON.stringify({ error: 'Valid employeeId and positive amount are required.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        if (recordType !== 'RECEIVED' && recordType !== 'SPENT') {
          return new Response(
            JSON.stringify({ error: 'recordType must be RECEIVED or SPENT.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        if (!description) {
          return new Response(
            JSON.stringify({ error: 'Description / reason is mandatory for petty cash records.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        const id = body.id || `pc-${Date.now()}`;
        const recordedAt = body.recordedAt || serverTime;
        const workMonth = body.workMonth || recordedAt.slice(0, 7);

        await env.DB.prepare(
          `INSERT OR IGNORE INTO petty_cash_records (
            id, employee_id, record_type, amount, description, recorded_at, work_month, created_by_user_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id,
          body.employeeId,
          recordType,
          amount,
          description,
          recordedAt,
          workMonth,
          body.createdUserId || body.employeeId,
          serverTime
        ).run();

        // Trigger real-time background Web Push to HR Manager & CEO (non-blocking)
        if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK) {
          const pushTask = (async () => {
            try {
              const { dateStr, timeStr } = formatSLShort(recordedAt);
              const empRow: any = await env.DB.prepare(
                'SELECT full_name FROM employees WHERE id = ?'
              ).bind(body.employeeId).first();
              const empName = empRow?.full_name || body.employeeName || 'Employee';
              const { results } = await env.DB.prepare(
                "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE role IN ('HR_MANAGER', 'CEO')"
              ).all<PushSubscriptionRecord>();
              await dispatchWebPush(env, results, {
                title: `Petty Cash (${recordType}) — ${empName}`,
                body: `${empName} recorded ${recordType.toLowerCase()} Rs. ${amount.toLocaleString()} (${description}) on ${dateStr} at ${timeStr}.`,
                tag: `pc-${id}`,
                url: '/',
              });
            } catch {
              // Push errors must never break petty cash recording
            }
          })();
          if (ctx?.waitUntil) ctx.waitUntil(pushTask);
        }

        return new Response(
          JSON.stringify({ success: true, id, recordedAt }),
          { status: 201, headers: corsHeaders }
        );
      }

      // 12. Salary & OT Rate History API (Date-Range / Project-Period Rates)
      if (path === '/api/rate-history' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT id, employee_id as employeeId, daily_rate as dailyRate, ot_rate as otRate,
                  effective_from as effectiveFrom, effective_to as effectiveTo,
                  changed_by_user_id as changedByUserId, reason, created_at as createdAt
           FROM rate_history
           ORDER BY effective_from DESC, created_at DESC`
        ).all();
        return new Response(JSON.stringify(results), { headers: corsHeaders });
      }

      if (path === '/api/rate-history' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();
        const dailyRate = Number(body.dailyRate);
        const otRate = Number(body.otRate);

        if (!body.employeeId || !body.effectiveFrom || isNaN(dailyRate) || isNaN(otRate)) {
          return new Response(
            JSON.stringify({ error: 'employeeId, effectiveFrom, dailyRate, and otRate are required.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        const id = body.id || `rate-${Date.now()}`;
        const effectiveTo = body.effectiveTo || null;

        await env.DB.prepare(
          `INSERT INTO rate_history (
            id, employee_id, daily_rate, ot_rate, effective_from, effective_to, changed_by_user_id, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id,
          body.employeeId,
          dailyRate,
          otRate,
          body.effectiveFrom,
          effectiveTo,
          body.changedByUserId || 'usr-hr-001',
          body.reason || null,
          serverTime
        ).run();

        // If this is an open-ended "Onward" rate starting today or earlier, keep employees.current_* in sync
        const todaySL = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
        if (!effectiveTo && body.effectiveFrom <= todaySL) {
          await env.DB.prepare(
            'UPDATE employees SET current_daily_rate = ?, current_ot_rate = ?, updated_at = ? WHERE id = ?'
          ).bind(dailyRate, otRate, serverTime, body.employeeId).run();
        }

        return new Response(
          JSON.stringify({ success: true, id }),
          { status: 201, headers: corsHeaders }
        );
      }

      if (path.startsWith('/api/rate-history/') && request.method === 'DELETE') {
        const rateId = path.replace('/api/rate-history/', '');
        await env.DB.prepare('DELETE FROM rate_history WHERE id = ?').bind(rateId).run();
        return new Response(JSON.stringify({ success: true, deletedId: rateId }), { headers: corsHeaders });
      }

      // 13. Web Push Subscription API (Real-Time Background Mobile Notifications)
      if (path === '/api/push/public-key' && request.method === 'GET') {
        return new Response(
          JSON.stringify({ publicKey: env.VAPID_PUBLIC_KEY || '' }),
          { headers: corsHeaders }
        );
      }

      if (path === '/api/push/subscribe' && request.method === 'POST') {
        const body: any = await request.json();
        const serverTime = new Date().toISOString();

        if (!body.userId || !body.role || !body.endpoint || !body.p256dh || !body.auth) {
          return new Response(
            JSON.stringify({ error: 'userId, role, endpoint, p256dh, and auth are required.' }),
            { status: 400, headers: corsHeaders }
          );
        }

        const id = `psub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await env.DB.prepare(
          `INSERT INTO push_subscriptions (
            id, user_id, employee_id, role, endpoint, p256dh, auth, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(endpoint) DO UPDATE SET
            user_id = excluded.user_id,
            employee_id = excluded.employee_id,
            role = excluded.role,
            p256dh = excluded.p256dh,
            auth = excluded.auth,
            updated_at = excluded.updated_at`
        ).bind(
          id,
          String(body.userId),
          body.employeeId ? String(body.employeeId) : null,
          String(body.role),
          String(body.endpoint),
          String(body.p256dh),
          String(body.auth),
          serverTime,
          serverTime
        ).run();

        return new Response(JSON.stringify({ success: true }), { status: 201, headers: corsHeaders });
      }

      if (path === '/api/push/unsubscribe' && request.method === 'POST') {
        const body: any = await request.json();
        if (body.endpoint) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?')
            .bind(String(body.endpoint))
            .run();
        }
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      // Fallback to static assets if non-API route was caught here
      if (env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }

      return new Response(JSON.stringify({ error: 'Endpoint not found' }), {
        status: 404,
        headers: corsHeaders,
      });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || 'Internal error' }), {
        status: 500,
        headers: corsHeaders,
      });
    }
  },
};
