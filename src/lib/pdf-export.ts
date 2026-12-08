import { PettyCashRecord, Employee } from '../types';

/**
 * Sanitize text for standard PDF Type1 Helvetica encoding (ASCII printable)
 */
function pdfText(str: string): string {
  return String(str || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncate(str: string, maxLen: number): string {
  const clean = String(str || '').trim();
  return clean.length > maxLen ? clean.slice(0, maxLen - 2) + '..' : clean;
}

function formatSLDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    const sl = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    const date = sl.toISOString().split('T')[0];
    const hh = sl.getUTCHours().toString().padStart(2, '0');
    const mm = sl.getUTCMinutes().toString().padStart(2, '0');
    return `${date} ${hh}:${mm}`;
  } catch {
    return iso.slice(0, 16);
  }
}

/**
 * Pure zero-dependency PDF 1.4 builder for Monthly Petty Cash Report
 * Downloads a crisp A4 PDF directly in the browser (mobile & desktop compatible).
 */
export function downloadPettyCashPDF(
  yearMonth: string,
  records: PettyCashRecord[],
  employees: Employee[]
): void {
  const monthRecords = records
    .filter((r) => (r.workMonth || r.recordedAt.slice(0, 7)) === yearMonth)
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

  let totalReceived = 0;
  let totalSpent = 0;
  const perEmp: Record<string, { name: string; received: number; spent: number }> = {};

  const rows = monthRecords.map((r) => {
    const emp = employees.find((e) => e.id === r.employeeId);
    const empName = r.employeeName || emp?.fullName || r.employeeId;
    if (!perEmp[r.employeeId]) {
      perEmp[r.employeeId] = { name: empName, received: 0, spent: 0 };
    }
    const recAmt = r.recordType === 'RECEIVED' ? r.amount : 0;
    const spAmt = r.recordType === 'SPENT' ? r.amount : 0;
    totalReceived += recAmt;
    totalSpent += spAmt;
    perEmp[r.employeeId].received += recAmt;
    perEmp[r.employeeId].spent += spAmt;
    const runningBal = totalReceived - totalSpent;

    return {
      date: formatSLDateTime(r.recordedAt),
      employee: empName,
      type: r.recordType,
      description: r.description,
      received: recAmt > 0 ? recAmt.toLocaleString() : '-',
      spent: spAmt > 0 ? spAmt.toLocaleString() : '-',
      balance: runningBal.toLocaleString(),
    };
  });

  const netBalance = totalReceived - totalSpent;

  // Build A4 pages (595 x 842 pt)
  const pageStreams: string[] = [];
  let ops: string[] = [];
  let y = 790;

  const pushText = (x: number, yPos: number, text: string, size = 9, bold = false, rgb = '0 0 0') => {
    const font = bold ? '/F2' : '/F1';
    ops.push(`BT ${font} ${size} Tf ${rgb} rg 1 0 0 1 ${x} ${yPos} Tm (${pdfText(text)}) Tj ET`);
  };

  const pushRect = (x: number, yPos: number, w: number, h: number, fillRgb: string) => {
    ops.push(`q ${fillRgb} rg ${x} ${yPos} ${w} ${h} re f Q`);
  };

  const pushLine = (x1: number, y1: number, x2: number, y2: number, strokeRgb = '0.82 0.85 0.88') => {
    ops.push(`q ${strokeRgb} RG 0.5 w ${x1} ${y1} m ${x2} ${y2} l S Q`);
  };

  const startNewPage = (isFirst: boolean) => {
    if (ops.length > 0) {
      pageStreams.push(ops.join('\n'));
      ops = [];
    }
    // Header Banner
    pushRect(30, 775, 535, 45, '0.008 0.208 0.235'); // #02353C
    pushText(42, 801, 'CNW ENGINEERING (PVT) LTD', 13, true, '1 1 1');
    pushText(42, 786, `MONTHLY PETTY CASH REPORT  |  PERIOD: ${yearMonth}`, 9, false, '0.757 0.965 0.929');
    pushText(420, 786, `Generated: ${formatSLDateTime(new Date().toISOString())}`, 7.5, false, '0.85 0.9 0.92');
    y = 755;

    if (isFirst) {
      // Summary Boxes
      pushRect(30, y - 34, 170, 38, '0.92 0.99 0.96');
      pushText(40, y - 10, 'TOTAL RECEIVED (COMPANY)', 7.5, true, '0.02 0.37 0.27');
      pushText(40, y - 26, `Rs. ${totalReceived.toLocaleString()}`, 12, true, '0.02 0.37 0.27');

      pushRect(212, y - 34, 170, 38, '1 0.94 0.94');
      pushText(222, y - 10, 'TOTAL SPENT (EXPENSES)', 7.5, true, '0.72 0.11 0.11');
      pushText(222, y - 26, `Rs. ${totalSpent.toLocaleString()}`, 12, true, '0.72 0.11 0.11');

      pushRect(395, y - 34, 170, 38, '0.94 0.97 1');
      pushText(405, y - 10, 'NET PETTY CASH BALANCE', 7.5, true, '0.05 0.25 0.55');
      pushText(405, y - 26, `Rs. ${netBalance.toLocaleString()}`, 12, true, '0.05 0.25 0.55');

      y -= 52;
    }

    // Table Header
    pushRect(30, y - 4, 535, 18, '0.1 0.26 0.29');
    pushText(36, y + 2, 'Date & Time', 8, true, '1 1 1');
    pushText(118, y + 2, 'Employee', 8, true, '1 1 1');
    pushText(202, y + 2, 'Type', 8, true, '1 1 1');
    pushText(248, y + 2, 'Description / Reason', 8, true, '1 1 1');
    pushText(408, y + 2, 'Received', 8, true, '1 1 1');
    pushText(462, y + 2, 'Spent', 8, true, '1 1 1');
    pushText(512, y + 2, 'Balance', 8, true, '1 1 1');
    y -= 18;
  };

  startNewPage(true);

  if (rows.length === 0) {
    pushText(36, y - 10, `No petty cash transactions recorded for ${yearMonth}.`, 9, false, '0.4 0.45 0.5');
    y -= 28;
  } else {
    rows.forEach((r, idx) => {
      if (y < 75) {
        startNewPage(false);
      }
      if (idx % 2 === 1) {
        pushRect(30, y - 4, 535, 16, '0.97 0.98 0.99');
      }
      pushText(36, y + 1, r.date, 7.5, false, '0.15 0.2 0.25');
      pushText(118, y + 1, truncate(r.employee, 16), 8, true, '0.05 0.12 0.18');
      pushText(
        202,
        y + 1,
        r.type,
        7.5,
        true,
        r.type === 'RECEIVED' ? '0.02 0.48 0.33' : '0.78 0.14 0.14'
      );
      pushText(248, y + 1, truncate(r.description, 32), 8, false, '0.2 0.25 0.3');
      pushText(408, y + 1, r.received, 8, false, '0.02 0.45 0.3');
      pushText(462, y + 1, r.spent, 8, false, '0.75 0.12 0.12');
      pushText(512, y + 1, r.balance, 8, true, '0.05 0.15 0.3');
      pushLine(30, y - 4, 565, y - 4);
      y -= 16;
    });
  }

  // Per-Employee Breakdown Section
  const empSummaries = Object.values(perEmp);
  if (empSummaries.length > 0) {
    y -= 16;
    if (y < 90 + empSummaries.length * 16) {
      startNewPage(false);
    }
    pushText(30, y, 'PER-EMPLOYEE PETTY CASH SUMMARY', 9.5, true, '0.008 0.208 0.235');
    y -= 16;
    pushRect(30, y - 4, 535, 16, '0.92 0.94 0.96');
    pushText(36, y + 1, 'Employee Name', 8, true, '0.1 0.15 0.2');
    pushText(270, y + 1, 'Total Received (LKR)', 8, true, '0.02 0.45 0.3');
    pushText(380, y + 1, 'Total Spent (LKR)', 8, true, '0.75 0.12 0.12');
    pushText(480, y + 1, 'Balance (LKR)', 8, true, '0.05 0.2 0.45');
    y -= 16;

    empSummaries.forEach((es) => {
      if (y < 60) startNewPage(false);
      const bal = es.received - es.spent;
      pushText(36, y + 1, truncate(es.name, 34), 8, true, '0.1 0.15 0.2');
      pushText(270, y + 1, `Rs. ${es.received.toLocaleString()}`, 8, false, '0.02 0.45 0.3');
      pushText(380, y + 1, `Rs. ${es.spent.toLocaleString()}`, 8, false, '0.75 0.12 0.12');
      pushText(480, y + 1, `Rs. ${bal.toLocaleString()}`, 8, true, '0.05 0.2 0.45');
      pushLine(30, y - 4, 565, y - 4);
      y -= 16;
    });
  }

  // Footer note
  pushText(30, 32, 'Note: Petty cash is for company operational expenses and is NOT deducted from employee salaries.', 7.5, false, '0.45 0.5 0.55');
  pageStreams.push(ops.join('\n'));

  // Assemble valid PDF 1.4 binary structure
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds: number[] = [];
  const pagesPlaceholderId = addObj(''); // filled later

  pageStreams.forEach((stream) => {
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[pagesPlaceholderId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${offsets[i].toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `CNW_PettyCash_${yearMonth}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
