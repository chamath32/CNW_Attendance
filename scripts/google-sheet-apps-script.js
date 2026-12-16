/**
 * CNW WORKFORCE — MATRIX-STYLE MONTHLY GOOGLE APPS SCRIPT WEBHOOK
 * 
 * SPECIFICATIONS:
 * 1. "Employees" Master Directory Tab:
 *    - Automatically updated whenever HR Manager adds, edits, or removes an employee.
 * 2. Monthly Attendance Tabs: "YYYY-MM" (e.g. "2026-12", "2027-01")
 *    - Main Column: Employee Full Name (e.g. "Kamal Perera")
 *    - Sub-columns: Start at (Green), OFF at (Light Red), Site (Light Blue), Total Hours (Light Orange)
 *    - All attendance data right-aligned; Total Hours formatted as "Total(OT)" e.g. "10(2)"
 *    - Monthly Summary Rows (Rows 35-39):
 *        Row 35: Total Working Hours
 *        Row 36: Total Overtime (OT) Hours
 *        Row 37: Gross Salary (LKR)
 *        Row 38: Less: Total Advances (LKR)
 *        Row 39: Final Net Salary (LKR)
 * 3. Monthly Advances Tabs: "Advances-YYYY-MM"
 *    - Records every salary advance (auto Date, Time, Employee, Description, Amount)
 *    - Automatically deducts from employee's Final Net Salary in "YYYY-MM"!
 * 4. Monthly Petty Cash Tabs: "PettyCash-YYYY-MM"
 *    - Records company petty cash RECEIVED & SPENT with mandatory reason
 *    - Automatically calculates Running Balance & Monthly Totals (NOT deducted from salary)
 */

function doGet(e) {
  return ContentService.createTextOutput("CNW Workforce Matrix + Advances + Petty Cash Webhook is active!")
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    var contents = e.postData ? e.postData.contents : "{}";
    var data = JSON.parse(contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = (data.action || "ATTENDANCE").toUpperCase();

    // 1. HR EMPLOYEE SYNC ACTIONS
    if (action === "ADD_EMPLOYEE" || action === "UPDATE_EMPLOYEE" || action === "DELETE_EMPLOYEE") {
      var empResult = handleEmployeeSync(ss, action, data);
      return ContentService.createTextOutput(JSON.stringify(empResult))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 2. SALARY ADVANCE RECORDING (Deducted from Final Monthly Salary)
    if (action === "ADD_ADVANCE") {
      var advResult = handleAddAdvance(ss, data);
      return ContentService.createTextOutput(JSON.stringify(advResult))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 3. PETTY CASH RECORDING (Company Use — Automatic Balance Calculation)
    if (action === "ADD_PETTY_CASH") {
      var pcResult = handleAddPettyCash(ss, data);
      return ContentService.createTextOutput(JSON.stringify(pcResult))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 3b. HR MANAGER: DELETE ATTENDANCE RECORD
    if (action === "DELETE_ATTENDANCE") {
      var delDate = new Date(data.effectiveEventTime || new Date().toISOString());
      var delMonth = Utilities.formatDate(delDate, "Asia/Colombo", "yyyy-MM");
      var delDay = parseInt(Utilities.formatDate(delDate, "Asia/Colombo", "d"), 10);
      var delEmp = data.employeeName || "Employee";
      var delType = (data.eventType || "").toUpperCase();
      var delSheet = ss.getSheetByName(delMonth);
      if (delSheet) {
        var delCol = getOrCreateEmployeeColumns(delSheet, delEmp);
        var delRow = 2 + delDay;
        if (delType === "START") {
          delSheet.getRange(delRow, delCol).clearContent();
          delSheet.getRange(delRow, delCol + 2).clearContent();
          delSheet.getRange(delRow, delCol + 3).clearContent();
        } else if (delType === "OFF") {
          delSheet.getRange(delRow, delCol + 1).clearContent();
          delSheet.getRange(delRow, delCol + 3).clearContent();
        } else if (delType === "MOVE") {
          delSheet.getRange(delRow, delCol + 2).clearContent();
        }
        recalculateEmployeeMonthlySummary(ss, delSheet, delMonth, delEmp, delCol, Number(data.dailyRate) || 2000, Number(data.otRate) || 300);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "success", action: "DELETE_ATTENDANCE" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 4. ATTENDANCE EVENT RECORDING (START / MOVE / OFF)
    var eventDateStr = data.effectiveEventTime || new Date().toISOString();
    var eventDate = new Date(eventDateStr);

    var yearMonth = Utilities.formatDate(eventDate, "Asia/Colombo", "yyyy-MM");
    var dayOfMonth = parseInt(Utilities.formatDate(eventDate, "Asia/Colombo", "d"), 10);
    var formattedTime = Utilities.formatDate(eventDate, "Asia/Colombo", "hh:mm a");

    var empName = data.employeeName || data.fullName || "Employee";
    var siteName = data.siteName || "CNW Site";
    var eventType = (data.eventType || "").toUpperCase();

    var sheet = ss.getSheetByName(yearMonth);
    if (!sheet) {
      sheet = initializeMonthlySheet(ss, yearMonth);
    }

    var colStart = getOrCreateEmployeeColumns(sheet, empName);
    var targetRow = 2 + dayOfMonth;

    var startCell = sheet.getRange(targetRow, colStart);
    var offCell = sheet.getRange(targetRow, colStart + 1);
    var siteCell = sheet.getRange(targetRow, colStart + 2);
    var hoursCell = sheet.getRange(targetRow, colStart + 3);

    if (eventType === "START") {
      startCell.setValue(formattedTime).setHorizontalAlignment("right");
      siteCell.setValue(siteName).setHorizontalAlignment("right");
    } else if (eventType === "MOVE") {
      var currentSite = siteCell.getValue();
      siteCell.setValue(currentSite ? (currentSite + " -> " + siteName) : siteName).setHorizontalAlignment("right");
    } else if (eventType === "OFF") {
      offCell.setValue(formattedTime).setHorizontalAlignment("right");
      if (!siteCell.getValue()) {
        siteCell.setValue(siteName).setHorizontalAlignment("right");
      }

      var startVal = startCell.getValue();
      if (startVal) {
        var hourStats = calculateWorkedHoursStats(startVal.toString(), formattedTime);
        hoursCell.setValue(hourStats.displayStr).setHorizontalAlignment("right");
      }

      recalculateEmployeeMonthlySummary(ss, sheet, yearMonth, empName, colStart, Number(data.dailyRate) || 2000, Number(data.otRate) || 300);
    }

    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      sheet: yearMonth,
      day: dayOfMonth,
      employee: empName
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Record Salary Advance in "Advances-YYYY-MM" & update Final Salary in "YYYY-MM"
 */
function handleAddAdvance(ss, data) {
  var recDate = new Date(data.recordedAt || new Date().toISOString());
  var yearMonth = data.workMonth || Utilities.formatDate(recDate, "Asia/Colombo", "yyyy-MM");
  var dateStr = Utilities.formatDate(recDate, "Asia/Colombo", "yyyy-MM-dd");
  var timeStr = Utilities.formatDate(recDate, "Asia/Colombo", "hh:mm a");

  var empName = data.employeeName || "Employee";
  var empCode = data.employeeCode || "";
  var amount = Number(data.amount) || 0;
  var description = data.description || "";

  var advTabName = "Advances-" + yearMonth;
  var advSheet = ss.getSheetByName(advTabName);
  if (!advSheet) {
    advSheet = ss.insertSheet(advTabName);
    var headers = [["Date", "Time", "Employee Name", "Employee Code", "Description (Optional)", "Advance Amount (LKR)"]];
    advSheet.getRange(1, 1, 1, 6).setValues(headers)
      .setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center");
    advSheet.setFrozenRows(1);
    advSheet.setColumnWidth(1, 100);
    advSheet.setColumnWidth(2, 90);
    advSheet.setColumnWidth(3, 160);
    advSheet.setColumnWidth(4, 110);
    advSheet.setColumnWidth(5, 240);
    advSheet.setColumnWidth(6, 150);
  }

  var nextRow = advSheet.getLastRow() + 1;
  advSheet.getRange(nextRow, 1, 1, 6).setValues([[dateStr, timeStr, empName, empCode, description, amount]]);
  advSheet.getRange(nextRow, 6).setHorizontalAlignment("right").setNumberFormat("#,##0.00");

  // Also update Row 38 (Total Advances) & Row 39 (Final Net Salary) on "YYYY-MM" attendance sheet
  var monthSheet = ss.getSheetByName(yearMonth);
  if (!monthSheet) {
    monthSheet = initializeMonthlySheet(ss, yearMonth);
  }
  var colStart = getOrCreateEmployeeColumns(monthSheet, empName);
  updateEmployeeAdvanceAndFinalSalary(ss, monthSheet, yearMonth, empName, colStart);

  return { status: "success", tab: advTabName, employee: empName, amount: amount };
}

/**
 * Compute sum of advances for an employee in "Advances-YYYY-MM"
 */
function getEmployeeMonthlyAdvanceTotal(ss, yearMonth, empName) {
  var advSheet = ss.getSheetByName("Advances-" + yearMonth);
  if (!advSheet) return 0;
  var lastRow = advSheet.getLastRow();
  if (lastRow < 2) return 0;

  var rows = advSheet.getRange(2, 3, lastRow - 1, 4).getValues(); // Col C (Name) .. Col F (Amount)
  var sum = 0;
  var target = empName.trim().toLowerCase();
  for (var i = 0; i < rows.length; i++) {
    var name = rows[i][0] ? rows[i][0].toString().trim().toLowerCase() : "";
    if (name === target) {
      sum += Number(rows[i][3]) || 0;
    }
  }
  return sum;
}

/**
 * Update Row 38 (Total Advances) and Row 39 (Final Net Salary) on the monthly attendance sheet
 */
function updateEmployeeAdvanceAndFinalSalary(ss, monthSheet, yearMonth, empName, colStart) {
  var hoursCol = colStart + 3;
  var totalAdv = getEmployeeMonthlyAdvanceTotal(ss, yearMonth, empName);

  // Parse existing Gross Salary in Row 37
  var grossStr = (monthSheet.getRange(37, hoursCol).getValue() || "0").toString();
  var grossNum = parseFloat(grossStr.replace(/[^0-9.-]/g, "")) || 0;
  var finalNet = Math.max(0, grossNum - totalAdv);

  monthSheet.getRange(38, hoursCol).setValue("Rs. " + totalAdv.toLocaleString()).setHorizontalAlignment("right");
  monthSheet.getRange(39, hoursCol).setValue("Rs. " + finalNet.toLocaleString()).setHorizontalAlignment("right");
}

/**
 * Record Petty Cash in "PettyCash-YYYY-MM" with automatic Running Balance & Summary Bar
 * NOTE: Petty cash is for company expenses and is NOT deducted from employee salary.
 */
function handleAddPettyCash(ss, data) {
  var recDate = new Date(data.recordedAt || new Date().toISOString());
  var yearMonth = data.workMonth || Utilities.formatDate(recDate, "Asia/Colombo", "yyyy-MM");
  var dateStr = Utilities.formatDate(recDate, "Asia/Colombo", "yyyy-MM-dd");
  var timeStr = Utilities.formatDate(recDate, "Asia/Colombo", "hh:mm a");

  var empName = data.employeeName || "Employee";
  var recordType = (data.recordType || "SPENT").toUpperCase();
  var amount = Number(data.amount) || 0;
  var description = data.description || "";

  var receivedAmt = recordType === "RECEIVED" ? amount : 0;
  var spentAmt = recordType === "SPENT" ? amount : 0;

  var pcTabName = "PettyCash-" + yearMonth;
  var pcSheet = ss.getSheetByName(pcTabName);
  if (!pcSheet) {
    pcSheet = ss.insertSheet(pcTabName);

    // Row 1: Live Summary Totals Banner
    pcSheet.getRange(1, 1, 1, 5).merge()
      .setValue("CNW PETTY CASH SUMMARY (" + yearMonth + ") — Company Use Only (Not Deducted From Salary)")
      .setBackground("#02353C").setFontColor("#C1F6ED").setFontWeight("bold");
    pcSheet.getRange(1, 6).setFormula("=SUM(F3:F1000)").setBackground("#ECFDF5").setFontColor("#065F46").setFontWeight("bold").setNumberFormat('"Rec: "#,##0');
    pcSheet.getRange(1, 7).setFormula("=SUM(G3:G1000)").setBackground("#FEF2F2").setFontColor("#991B1B").setFontWeight("bold").setNumberFormat('"Spent: "#,##0');
    pcSheet.getRange(1, 8).setFormula("=SUM(F3:F1000)-SUM(G3:G1000)").setBackground("#EFF6FF").setFontColor("#1E3A8A").setFontWeight("bold").setNumberFormat('"Bal: "#,##0');

    // Row 2: Column Headers
    var headers = [["Date", "Time", "Employee Name", "Type", "Description / Reason", "Received (LKR)", "Spent (LKR)", "Running Balance (LKR)"]];
    pcSheet.getRange(2, 1, 1, 8).setValues(headers)
      .setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center");
    pcSheet.setFrozenRows(2);

    pcSheet.setColumnWidth(1, 100);
    pcSheet.setColumnWidth(2, 85);
    pcSheet.setColumnWidth(3, 150);
    pcSheet.setColumnWidth(4, 95);
    pcSheet.setColumnWidth(5, 260);
    pcSheet.setColumnWidth(6, 125);
    pcSheet.setColumnWidth(7, 125);
    pcSheet.setColumnWidth(8, 145);
  }

  var nextRow = Math.max(3, pcSheet.getLastRow() + 1);
  pcSheet.getRange(nextRow, 1, 1, 7).setValues([[
    dateStr, timeStr, empName, recordType, description,
    receivedAmt > 0 ? receivedAmt : "",
    spentAmt > 0 ? spentAmt : ""
  ]]);

  // Running Balance Formula in Column H
  if (nextRow === 3) {
    pcSheet.getRange(nextRow, 8).setFormula("=F3-G3");
  } else {
    pcSheet.getRange(nextRow, 8).setFormula("=H" + (nextRow - 1) + "+F" + nextRow + "-G" + nextRow);
  }

  pcSheet.getRange(nextRow, 6, 1, 3).setHorizontalAlignment("right").setNumberFormat("#,##0.00");

  return { status: "success", tab: pcTabName, employee: empName, recordType: recordType, amount: amount };
}

/**
 * Sync HR Employee Add / Update / Delete across BOTH:
 * 1. "Employees" master directory tab
 * 2. Current month's "YYYY-MM" attendance sheet tab
 */
function handleEmployeeSync(ss, action, data) {
  var empSheet = getOrCreateEmployeesSheet(ss);
  var empCode = data.employeeCode || "";
  var empName = data.employeeName || "Employee";
  var prevName = data.previousFullName || empName;
  var callingName = data.callingName || "";
  var username = data.username || "";
  var designation = data.designation || "Site Worker";
  var phone = data.phone || "";
  var dailyRate = Number(data.dailyRate) || 2000;
  var otRate = Number(data.otRate) || 300;
  var status = action === "DELETE_EMPLOYEE" ? "Inactive" : "Active";
  var updatedAt = Utilities.formatDate(new Date(), "Asia/Colombo", "yyyy-MM-dd hh:mm a");

  var lastRow = empSheet.getLastRow();
  var foundRow = -1;
  if (lastRow >= 2) {
    var rows = empSheet.getRange(2, 1, lastRow - 1, 9).getValues();
    for (var i = 0; i < rows.length; i++) {
      var rowCode = rows[i][0] ? rows[i][0].toString().trim().toLowerCase() : "";
      var rowName = rows[i][1] ? rows[i][1].toString().trim().toLowerCase() : "";
      if ((empCode && rowCode === empCode.toLowerCase()) ||
          (prevName && rowName === prevName.toLowerCase()) ||
          (empName && rowName === empName.toLowerCase())) {
        foundRow = i + 2;
        break;
      }
    }
  }

  var rowValues = [[empCode, empName, callingName, username, designation, phone, dailyRate, otRate, status, updatedAt]];
  if (foundRow > 0) {
    empSheet.getRange(foundRow, 1, 1, 10).setValues(rowValues);
  } else {
    empSheet.getRange(lastRow + 1, 1, 1, 10).setValues(rowValues);
  }

  var currentYearMonth = Utilities.formatDate(new Date(), "Asia/Colombo", "yyyy-MM");
  var monthSheet = ss.getSheetByName(currentYearMonth);
  if (!monthSheet) {
    monthSheet = initializeMonthlySheet(ss, currentYearMonth);
  }

  if (action === "ADD_EMPLOYEE") {
    getOrCreateEmployeeColumns(monthSheet, empName);
  } else if (action === "UPDATE_EMPLOYEE" && prevName !== empName) {
    renameEmployeeColumnHeader(monthSheet, prevName, empName);
  }

  return { status: "success", action: action, employee: empName, monthSheet: currentYearMonth };
}

function getOrCreateEmployeesSheet(ss) {
  var sheet = ss.getSheetByName("Employees");
  if (sheet) return sheet;

  sheet = ss.insertSheet("Employees");
  var headers = [[
    "Employee Code", "Full Name", "Calling Name", "Username",
    "Designation", "Phone", "Daily Rate (LKR)", "OT Rate (LKR/hr)",
    "Status", "Last Updated"
  ]];
  sheet.getRange(1, 1, 1, 10).setValues(headers)
    .setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center");
  sheet.setFrozenRows(1);

  var widths = [115, 160, 110, 110, 130, 120, 120, 120, 90, 145];
  for (var i = 0; i < widths.length; i++) {
    sheet.setColumnWidth(i + 1, widths[i]);
  }
  return sheet;
}

function renameEmployeeColumnHeader(sheet, oldName, newName) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 3) return;
  var row1Values = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var c = 2; c < lastCol; c += 4) {
    if (row1Values[c] && row1Values[c].toString().trim().toLowerCase() === oldName.trim().toLowerCase()) {
      sheet.getRange(1, c + 1).setValue(newName);
      return;
    }
  }
}

/**
 * Initialize a new monthly sheet with Date rows (1 to 31) and Summary rows (35 to 39)
 */
function initializeMonthlySheet(ss, yearMonth) {
  var sheet = ss.insertSheet(yearMonth);

  sheet.getRange(1, 1, 2, 1).merge().setValue("Date").setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center").setVerticalAlignment("middle");
  sheet.getRange(1, 2, 2, 1).merge().setValue("Day").setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center").setVerticalAlignment("middle");

  sheet.setColumnWidth(1, 100);
  sheet.setColumnWidth(2, 90);
  sheet.setFrozenColumns(2);
  sheet.setFrozenRows(2);

  var parts = yearMonth.split("-");
  var year = parseInt(parts[0], 10);
  var month = parseInt(parts[1], 10);
  var daysInMonth = new Date(year, month, 0).getDate();

  var dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var dateRows = [];
  for (var d = 1; d <= daysInMonth; d++) {
    var curDate = new Date(year, month - 1, d);
    var dateString = year + "-" + (month < 10 ? "0" + month : month) + "-" + (d < 10 ? "0" + d : d);
    dateRows.push([dateString, dayNames[curDate.getDay()]]);
  }

  var dateRange = sheet.getRange(3, 1, daysInMonth, 2);
  dateRange.setValues(dateRows).setHorizontalAlignment("center");

  for (var r = 3; r <= 2 + daysInMonth; r++) {
    if (r % 2 === 0) {
      sheet.getRange(r, 1, 1, 2).setBackground("#F8FAFC");
    }
  }

  // Row 34: Separator
  sheet.getRange(34, 1, 1, 2).merge().setValue("").setBackground("#E2E8F0");

  // Summary Labels in Columns A & B: Rows 35 to 39
  var summaryLabels = [
    ["Total Working Hours", ""],
    ["Total Overtime (OT) Hours", ""],
    ["Gross Salary (LKR)", ""],
    ["Less: Salary Advances (LKR)", ""],
    ["Final Net Salary (LKR)", ""]
  ];
  sheet.getRange(35, 1, 5, 2).setValues(summaryLabels);
  sheet.getRange(35, 1, 1, 2).merge().setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("right");
  sheet.getRange(36, 1, 1, 2).merge().setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("right");
  sheet.getRange(37, 1, 1, 2).merge().setBackground("#02353C").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("right");
  sheet.getRange(38, 1, 1, 2).merge().setBackground("#78350F").setFontColor("#FEF3C7").setFontWeight("bold").setHorizontalAlignment("right");
  sheet.getRange(39, 1, 1, 2).merge().setBackground("#065F46").setFontColor("#C1F6ED").setFontWeight("bold").setHorizontalAlignment("right");

  return sheet;
}

function getOrCreateEmployeeColumns(sheet, empName) {
  var lastCol = sheet.getLastColumn();

  if (lastCol >= 3) {
    var row1Values = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    for (var c = 2; c < lastCol; c += 4) {
      if (row1Values[c] && row1Values[c].toString().trim().toLowerCase() === empName.trim().toLowerCase()) {
        return c + 1;
      }
    }
  }

  var newCol = Math.max(3, lastCol + 1);

  sheet.getRange(1, newCol, 1, 4).merge()
    .setValue(empName)
    .setBackground("#02353C")
    .setFontColor("#FFFFFF")
    .setFontWeight("bold")
    .setHorizontalAlignment("center");

  var headers = [["Start at", "OFF at", "Site", "Total Hours"]];
  var subHeaderRange = sheet.getRange(2, newCol, 1, 4);
  subHeaderRange.setValues(headers).setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center");

  sheet.getRange(2, newCol).setBackground("#2EAF7D");     // Green
  sheet.getRange(2, newCol + 1).setBackground("#F87171"); // Light Red
  sheet.getRange(2, newCol + 2).setBackground("#60A5FA"); // Light Blue
  sheet.getRange(2, newCol + 3).setBackground("#FB923C"); // Light Orange

  sheet.setColumnWidth(newCol, 95);
  sheet.setColumnWidth(newCol + 1, 95);
  sheet.setColumnWidth(newCol + 2, 140);
  sheet.setColumnWidth(newCol + 3, 105);

  sheet.getRange(3, newCol, 31, 4).setHorizontalAlignment("right");

  sheet.getRange(34, newCol, 1, 4).setBackground("#E2E8F0");
  sheet.getRange(35, newCol, 1, 4).setBackground("#F8FAFC").setHorizontalAlignment("right").setFontWeight("bold");
  sheet.getRange(36, newCol, 1, 4).setBackground("#F8FAFC").setHorizontalAlignment("right").setFontWeight("bold");
  sheet.getRange(37, newCol, 1, 4).setBackground("#F8FAFC").setHorizontalAlignment("right").setFontWeight("bold");
  sheet.getRange(38, newCol, 1, 4).setBackground("#FFFBEB").setHorizontalAlignment("right").setFontWeight("bold").setFontColor("#B45309");
  sheet.getRange(39, newCol, 1, 4).setBackground("#ECFDF5").setHorizontalAlignment("right").setFontWeight("bold").setFontColor("#065F46");

  return newCol;
}

function calculateWorkedHoursStats(startStr, offStr) {
  try {
    var parseTime = function(tStr) {
      var match = tStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (!match) return null;
      var h = parseInt(match[1], 10);
      var m = parseInt(match[2], 10);
      var ampm = match[3].toUpperCase();
      if (ampm === "PM" && h < 12) h += 12;
      if (ampm === "AM" && h === 12) h = 0;
      return h + m / 60;
    };

    var s = parseTime(startStr);
    var o = parseTime(offStr);
    if (s === null || o === null) return { totalPaid: 0, otHours: 0, displayStr: "" };

    var elapsed = o - s;
    if (elapsed < 0) elapsed += 24;

    var paid = elapsed > 5.0 ? Math.max(0, elapsed - 1.0) : elapsed;
    paid = Math.round(paid * 10) / 10;

    var ot = Math.max(0, paid - 8.0);
    ot = Math.round(ot * 10) / 10;

    return { totalPaid: paid, otHours: ot, displayStr: paid + "(" + ot + ")" };
  } catch (e) {
    return { totalPaid: 0, otHours: 0, displayStr: "" };
  }
}

/**
 * Recompute Monthly Summary Totals for an employee (Rows 35-39) including Advance Deductions
 */
function recalculateEmployeeMonthlySummary(ss, sheet, yearMonth, empName, colStart, dailyRate, otRate) {
  try {
    var hoursCol = colStart + 3;
    var values = sheet.getRange(3, hoursCol, 31, 1).getValues();

    var sumTotalPaid = 0;
    var sumOT = 0;
    var daysWorked = 0;

    for (var i = 0; i < values.length; i++) {
      var cellVal = values[i][0] ? values[i][0].toString() : "";
      var match = cellVal.match(/([\d.]+)\(([\d.]+)\)/);
      if (match) {
        sumTotalPaid += parseFloat(match[1]);
        sumOT += parseFloat(match[2]);
        daysWorked++;
      }
    }

    sumTotalPaid = Math.round(sumTotalPaid * 10) / 10;
    sumOT = Math.round(sumOT * 10) / 10;

    var grossSalary = (daysWorked * dailyRate) + (sumOT * otRate);
    var totalAdvances = getEmployeeMonthlyAdvanceTotal(ss, yearMonth, empName);
    var finalNetSalary = Math.max(0, grossSalary - totalAdvances);

    sheet.getRange(35, hoursCol).setValue(sumTotalPaid + " hrs");
    sheet.getRange(36, hoursCol).setValue(sumOT + " hrs");
    sheet.getRange(37, hoursCol).setValue("Rs. " + grossSalary.toLocaleString());
    sheet.getRange(38, hoursCol).setValue("Rs. " + totalAdvances.toLocaleString());
    sheet.getRange(39, hoursCol).setValue("Rs. " + finalNetSalary.toLocaleString());
  } catch (e) {}
}

/**
 * ONE-CLICK UTILITY to initialize clean sheets for testing
 */
function resetSheetsForCleanTesting() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var currentYearMonth = Utilities.formatDate(new Date(), "Asia/Colombo", "yyyy-MM");

  var oldEmp = ss.getSheetByName("Employees");
  if (oldEmp) ss.deleteSheet(oldEmp);

  var oldMonth = ss.getSheetByName(currentYearMonth);
  if (oldMonth) ss.deleteSheet(oldMonth);

  handleEmployeeSync(ss, "ADD_EMPLOYEE", {
    employeeCode: "CNW-E001",
    employeeName: "Kamal Perera",
    callingName: "Kamal",
    username: "kamal",
    designation: "Senior Mason",
    phone: "+94771234567",
    dailyRate: 2000,
    otRate: 300
  });

  handleEmployeeSync(ss, "ADD_EMPLOYEE", {
    employeeCode: "CNW-E002",
    employeeName: "Nimal Silva",
    callingName: "Nimal",
    username: "nimal",
    designation: "Electrician",
    phone: "+94772345678",
    dailyRate: 2500,
    otRate: 350
  });
}
