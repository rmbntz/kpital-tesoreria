import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { CashFlowReport, CashMovement } from '../types/cash';
import { formatCurrency, formatDateTime, formatWithSymbol, round2 } from './format';

function dateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function exportMovementsToExcel(
  movements: CashMovement[],
  fileLabel = 'movimientos'
): void {
  const rows = movements.map((m) => ({
    Folio: m.folio,
    Fecha: formatDateTime(m.createdAt),
    Origen:
      m.origin === 'TRASLADO'
        ? 'TRASLADO'
        : m.origin === 'AJUSTE_ARQUEO'
        ? 'AJUSTE_ARQUEO'
        : 'MANUAL',
    Dirección: m.type,
    Casilla: m.casillaNombre,
    Moneda: m.currencyCode,
    Monto: round2(m.type === 'ENTRADA' ? m.amount : -m.amount),
    Categoría: m.categoryName,
    Tercero: m.thirdParty,
    Referencia: m.reference ?? '',
    Nota: m.note,
    Estado: m.status,
    Usuario: m.createdBy,
    'Motivo Anulación': m.voidReason ?? '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Movimientos');
  XLSX.writeFile(workbook, `kpital-${fileLabel}-${dateStamp()}.xlsx`);
}

export function exportMovementsToPdf(
  movements: CashMovement[],
  companyName: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`${companyName} · Libro de Movimientos`, 14, 15);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Generado: ${formatDateTime(new Date().toISOString())}  ·  Registros: ${movements.length}`,
    14,
    21
  );

  autoTable(doc, {
    startY: 26,
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [0, 177, 157], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    head: [['Folio', 'Fecha', 'Tipo', 'Casilla', 'Categoría', 'Tercero', 'Referencia', 'Monto', 'Estado']],
    body: movements.map((m) => [
      m.folio,
      formatDateTime(m.createdAt),
      m.origin === 'TRASLADO'
        ? `TRASLADO (${m.type === 'ENTRADA' ? '+' : '-'})`
        : m.origin === 'AJUSTE_ARQUEO'
        ? 'AJUSTE'
        : m.type,
      m.casillaNombre,
      m.categoryName,
      m.thirdParty,
      m.reference ?? '—',
      `${m.type === 'ENTRADA' ? '+' : '-'}${formatWithSymbol(m.amount, m.currencySymbol)}`,
      m.status,
    ]),
  });

  doc.save(`kpital-movimientos-${dateStamp()}.pdf`);
}

export function exportCashFlowToExcel(report: CashFlowReport): void {
  const dayRows = report.days.map((d) => ({
    Fecha: d.dateKey,
    Etiqueta: d.label,
    Movimientos: d.count,
    'Entradas (USD eq.)': round2(d.inflowsUsd),
    'Salidas (USD eq.)': round2(d.outflowsUsd),
    'Flujo Neto (USD eq.)': round2(d.netUsd),
  }));

  const catRows = report.byCategory.map((c) => ({
    Categoría: c.categoryName,
    Movimientos: c.count,
    'Entradas (USD eq.)': round2(c.inflowsUsd),
    'Salidas (USD eq.)': round2(c.outflowsUsd),
    'Flujo Neto (USD eq.)': round2(c.netUsd),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(dayRows), 'Flujo Diario');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(catRows), 'Por Categoría');
  XLSX.writeFile(workbook, `kpital-reporte-${report.dateFrom}-a-${report.dateTo}.xlsx`);
}

export function exportCashFlowToPdf(
  report: CashFlowReport,
  companyName: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`${companyName} · Reporte de Flujo de Caja`, 14, 16);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const scope = report.filteredCasillaNombre ? `  ·  Casilla: ${report.filteredCasillaNombre}` : '';
  doc.text(
    `Período: ${report.dateFrom} al ${report.dateTo}${scope}  ·  Excluye traslados internos`,
    14,
    22
  );

  autoTable(doc, {
    startY: 28,
    head: [['Entradas (USD eq.)', 'Salidas (USD eq.)', 'Flujo Neto (USD eq.)', 'Movimientos']],
    body: [[
      formatCurrency(report.totalInflowsUsd, 'USD'),
      formatCurrency(report.totalOutflowsUsd, 'USD'),
      formatCurrency(report.netUsd, 'USD', true),
      String(report.totalMovements),
    ]],
    headStyles: { fillColor: [0, 177, 157], textColor: 255 },
    styles: { fontSize: 9, halign: 'center' },
  });

  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 48;

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Resumen por Categoría', 14, afterSummaryY + 8);

  autoTable(doc, {
    startY: afterSummaryY + 12,
    head: [['Categoría', 'Movs.', 'Entradas', 'Salidas', 'Neto']],
    body: report.byCategory.map((c) => [
      c.categoryName,
      String(c.count),
      formatCurrency(c.inflowsUsd, 'USD'),
      formatCurrency(c.outflowsUsd, 'USD'),
      formatCurrency(c.netUsd, 'USD', true),
    ]),
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255 },
  });

  const afterCatY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 90;

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Detalle Diario (Entradas vs Salidas)', 14, afterCatY + 8);

  autoTable(doc, {
    startY: afterCatY + 12,
    head: [['Fecha', 'Movs.', 'Entradas', 'Salidas', 'Neto']],
    body: report.days.map((d) => [
      d.label,
      String(d.count),
      formatCurrency(d.inflowsUsd, 'USD'),
      formatCurrency(d.outflowsUsd, 'USD'),
      formatCurrency(d.netUsd, 'USD', true),
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [0, 177, 157], textColor: 255 },
  });

  doc.save(`kpital-reporte-${report.dateFrom}-a-${report.dateTo}.pdf`);
}
