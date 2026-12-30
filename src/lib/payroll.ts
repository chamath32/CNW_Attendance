import { DailyPayrollCalculation, Employee, RateHistoryRecord } from '../types';

/**
 * Resolve the effective Daily Rate & OT Rate for an employee on a specific work date (YYYY-MM-DD).
 * - Matches rate_history entries where effectiveFrom <= workDate <= effectiveTo (or effectiveTo is null = Onward).
 * - Project-period bounded overrides (effectiveTo set) take priority over open-ended "Onward" rates.
 * - Falls back safely to employee.currentDailyRate / employee.currentOtRate if no rule matches.
 */
export function getEffectiveRatesForDate(
  employee: Employee,
  workDateYYYYMMDD: string,
  rateHistory: RateHistoryRecord[] = []
): { dailyRate: number; otRate: number } {
  const matching = rateHistory.filter((r) => {
    if (r.employeeId !== employee.id) return false;
    if (workDateYYYYMMDD < r.effectiveFrom) return false;
    if (r.effectiveTo && workDateYYYYMMDD > r.effectiveTo) return false;
    return true;
  });

  if (matching.length === 0) {
    return {
      dailyRate: employee.currentDailyRate,
      otRate: employee.currentOtRate,
    };
  }

  // Prefer bounded project-period overrides first, then latest effectiveFrom, then latest createdAt
  matching.sort((a, b) => {
    const aBounded = a.effectiveTo ? 1 : 0;
    const bBounded = b.effectiveTo ? 1 : 0;
    if (aBounded !== bBounded) return bBounded - aBounded;
    if (a.effectiveFrom !== b.effectiveFrom) return b.effectiveFrom.localeCompare(a.effectiveFrom);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return {
    dailyRate: matching[0].dailyRate,
    otRate: matching[0].otRate,
  };
}

export interface PayrollParams {
  sessionGroupId: string;
  employeeId: string;
  workDate: string; // YYYY-MM-DD
  startTime: string; // ISO string
  offTime: string;   // ISO string
  dailyRate: number;
  otRate: number;
  unpaidBreakHours?: number; // Standard 1.0 hr (12 PM - 1 PM)
  normalWorkHours?: number;  // Standard 8.0 hrs
}

/**
 * Round a number to two decimal places
 */
export function round2(num: number): number {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Get fractional hour of day in Sri Lanka timezone (UTC+05:30)
 */
function getSriLankanDecimalHour(date: Date): number {
  // Convert UTC timestamp to Sri Lanka (UTC+5.5 hours)
  const utcMs = date.getTime();
  const slOffsetMs = 5.5 * 60 * 60 * 1000;
  const slDate = new Date(utcMs + slOffsetMs);
  return slDate.getUTCHours() + slDate.getUTCMinutes() / 60;
}

/**
 * Determine if a shift spans across the standard lunch break window (12:00 PM - 1:00 PM).
 * If a shift ends before/at 12:00 PM (morning half-day) or starts at/after 1:00 PM (afternoon half-day),
 * no lunch break deduction applies.
 */
export function determineBreakDeduction(start: Date, off: Date, standardBreakHours: number = 1.0): number {
  const elapsedMillis = off.getTime() - start.getTime();
  const isMultiDay = elapsedMillis > 16 * 60 * 60 * 1000;

  if (isMultiDay) {
    return standardBreakHours;
  }

  const startHourSL = getSriLankanDecimalHour(start);
  const offHourSL = getSriLankanDecimalHour(off);

  // Morning half-day: starts in morning and ends at or before 12:15 PM
  if (startHourSL < 12.0 && offHourSL <= 12.25) {
    return 0.0;
  }

  // Afternoon half-day: starts at or after 12:75 PM / 1:00 PM
  if (startHourSL >= 12.75 && offHourSL > 12.75) {
    return 0.0;
  }

  // Shift crosses lunch break window
  return standardBreakHours;
}

/**
 * Calculate daily working hours and payroll strictly according to CNW rules confirmed by owner:
 * 1. Normal shift window: 8:00 AM to 5:00 PM (9 hrs incl. 12 PM – 1 PM lunch = 1 full daily payment, no lunch pay deduction).
 * 2. Half-day: Ending before 12 PM or starting after 1 PM has 0 lunch deduction (4 paid hours).
 * 3. Every hour worked outside 8:00 AM – 5:00 PM (before 8:00 AM or after 5:00 PM, including overnight) is paid at the OT rate.
 * 4. Pure night / OT-only shifts (starting after 5:00 PM or before 6:00 AM without a daytime shift) pay strictly OT rate with Rs. 0 base daily pay.
 */
export function calculateDailyPayroll(params: PayrollParams): DailyPayrollCalculation {
  const {
    sessionGroupId,
    employeeId,
    workDate,
    startTime,
    offTime,
    dailyRate,
    otRate,
    unpaidBreakHours = 1.0,
    normalWorkHours = 8.0,
  } = params;

  const startDate = new Date(startTime);
  const offDate = new Date(offTime);

  const startMs = startDate.getTime();
  const offMs = offDate.getTime();

  if (isNaN(startMs) || isNaN(offMs)) {
    throw new Error('Invalid start or off time provided to calculateDailyPayroll');
  }

  if (offMs < startMs) {
    throw new Error('OFF time cannot be earlier than START time');
  }

  // Elapsed hours between START and OFF
  const elapsedMillis = offMs - startMs;
  const elapsedHours = round2(elapsedMillis / (1000 * 60 * 60));

  // Determine Sri Lanka calendar date of shift start
  const slOffsetMs = 5.5 * 60 * 60 * 1000;
  const startSLDateStr = new Date(startMs + slOffsetMs).toISOString().split('T')[0];
  const startHourSL = getSriLankanDecimalHour(startDate);

  // Normal daytime window on start date: 08:00 AM to 05:00 PM Sri Lanka time
  const dayStart8AM = new Date(`${startSLDateStr}T08:00:00+05:30`).getTime();
  const dayEnd5PM = new Date(`${startSLDateStr}T17:00:00+05:30`).getTime();

  // Compute overlap with start date's 8:00 AM – 5:00 PM window
  const overlapStart = Math.max(startMs, dayStart8AM);
  const overlapEnd = Math.min(offMs, dayEnd5PM);
  const normalWindowOverlapHrs = overlapEnd > overlapStart ? (overlapEnd - overlapStart) / (1000 * 60 * 60) : 0;

  // Check if this is a Pure Night / OT-Only shift:
  // Starts after 5:00 PM (17:00) or before 6:00 AM (06:00) AND has no meaningful daytime shift overlap (< 2 hrs)
  const nextDayStr = new Date(startMs + slOffsetMs + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const nextDay8AM = new Date(`${nextDayStr}T08:00:00+05:30`).getTime();
  const nextDay5PM = new Date(`${nextDayStr}T17:00:00+05:30`).getTime();
  const nextOverlapStart = Math.max(startMs, nextDay8AM);
  const nextOverlapEnd = Math.min(offMs, nextDay5PM);
  const nextDayOverlapHrs = nextOverlapEnd > nextOverlapStart ? (nextOverlapEnd - nextOverlapStart) / (1000 * 60 * 60) : 0;

  const isPureNightOrOtShift =
    (startHourSL >= 17.0 || startHourSL < 6.0) &&
    normalWindowOverlapHrs === 0 &&
    nextDayOverlapHrs < 2.0;

  if (isPureNightOrOtShift) {
    const overtimeHours = elapsedHours;
    const overtimePay = round2(overtimeHours * otRate);
    return {
      sessionGroupId,
      employeeId,
      workDate,
      startTime,
      offTime,
      elapsedHours,
      unpaidBreakHours: 0,
      paidHours: overtimeHours,
      regularHours: 0,
      overtimeHours,
      shortageHours: 0,
      dailyRateApplied: dailyRate,
      otRateApplied: otRate,
      basePay: 0,
      overtimePay,
      shortageDeduction: 0,
      netDailyPay: overtimePay,
      isMissingOff: false,
    };
  }

  // Daytime shift: 8:00 AM – 5:00 PM counts as the normal daily window (1 hr lunch included in 9h span = 8 paid hrs)
  const applicableBreak = determineBreakDeduction(startDate, offDate, unpaidBreakHours);
  const regularHours = round2(Math.max(0, Math.min(normalWorkHours, normalWindowOverlapHrs - applicableBreak)));

  // Every hour outside 8:00 AM – 5:00 PM (early morning before 8 AM OR evening/overnight after 5 PM) is OT
  const overtimeHours = round2(Math.max(0, elapsedHours - normalWindowOverlapHrs));
  const paidHours = round2(regularHours + overtimeHours);

  // Shortage: regular hours short of the standard 8.0 paid daytime hours
  const shortageHours = round2(Math.max(0, normalWorkHours - regularHours));

  // Financials (LKR)
  const basePay = dailyRate;
  const overtimePay = round2(overtimeHours * otRate);
  const shortageDeduction = round2(shortageHours * otRate);
  const netDailyPay = round2(basePay + overtimePay - shortageDeduction);

  return {
    sessionGroupId,
    employeeId,
    workDate,
    startTime,
    offTime,
    elapsedHours,
    unpaidBreakHours: applicableBreak,
    paidHours,
    regularHours,
    overtimeHours,
    shortageHours,
    dailyRateApplied: dailyRate,
    otRateApplied: otRate,
    basePay,
    overtimePay,
    shortageDeduction,
    netDailyPay,
    isMissingOff: false,
  };
}
