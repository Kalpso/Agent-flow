export interface CsvColumnMapping {
  hasHeader: boolean;
  phoneCol: number;
  nameCol: number | null;
  refCol: number | null;
}

export interface ParsedCsvRowItem {
  rowNumber: number;
  phone_number: string;
  customer_name?: string;
  reference_field?: string;
}

const PHONE_HEADER_ALIASES = new Set([
  'phone',
  'phone_number',
  'phonenumber',
  'mobile',
  'mobile_number',
  'msisdn',
  'tel',
  'telephone',
  'number',
  'contact',
  'cell',
  'customer_phone',
]);

const NAME_HEADER_ALIASES = new Set([
  'name',
  'customer_name',
  'customername',
  'full_name',
  'fullname',
  'customer',
  'subscriber',
  'subscriber_name',
  'client',
  'client_name',
]);

const REF_HEADER_ALIASES = new Set([
  'ref',
  'reference',
  'reference_field',
  'referencefield',
  'account',
  'order_id',
  'notes',
  'note',
  'tag',
]);

function detectDelimiter(sampleLine: string): ',' | ';' | '\t' {
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < sampleLine.length; i++) {
    const ch = sampleLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }

  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas && semis > tabs) return ';';
  return ',';
}

/**
 * Parses CSV/TSV text cleanly with UTF-8 BOM handling, quoted commas/newlines, and escaped quotes.
 */
export function parseCsvMatrix(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  const firstNonEmptyLine =
    cleaned.split(/\r?\n/).find(line => line.trim().length > 0) || '';
  if (!firstNonEmptyLine) return [];

  const delimiter = detectDelimiter(firstNonEmptyLine);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some(c => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some(c => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some(c => c.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function normalizeHeaderToken(cell: string): string {
  return cell
    .toLowerCase()
    .trim()
    .replace(/[\s\-]+/g, '_');
}

function looksLikePhoneSample(cell: string): boolean {
  const compact = cell.replace(/[\s\-\(\)\.]/g, '');
  return /^(?:\+?254|0)[17]\d{7,9}$/.test(compact) || /^\d{9,12}$/.test(compact);
}

/**
 * Automatically detects header row presence and maps phone, customer_name, and reference columns.
 */
export function detectCsvColumnMapping(rows: string[][]): CsvColumnMapping {
  if (rows.length === 0) {
    return { hasHeader: false, phoneCol: 0, nameCol: 1, refCol: null };
  }

  const firstRow = rows[0];
  const normalized = firstRow.map(normalizeHeaderToken);

  let phoneCol = -1;
  let nameCol: number | null = null;
  let refCol: number | null = null;

  normalized.forEach((token, idx) => {
    if (phoneCol === -1 && (PHONE_HEADER_ALIASES.has(token) || token.includes('phone') || token.includes('msisdn') || token.includes('mobile'))) {
      phoneCol = idx;
    } else if (nameCol === null && (NAME_HEADER_ALIASES.has(token) || token.includes('name') || token.includes('customer'))) {
      nameCol = idx;
    } else if (refCol === null && (REF_HEADER_ALIASES.has(token) || token.includes('ref'))) {
      refCol = idx;
    }
  });

  // Determine if row 0 is a header row
  const anyHeaderMatch = phoneCol !== -1 || nameCol !== null || refCol !== null;
  const firstRowHasAnyPhone = firstRow.some(looksLikePhoneSample);
  const firstRowHasLetters = firstRow.some(c => /[a-zA-Z]{2,}/.test(c));
  const hasHeader = anyHeaderMatch || (!firstRowHasAnyPhone && firstRowHasLetters && rows.length > 1);

  if (phoneCol === -1) {
    // Pick first column containing phone-like values in data rows
    const dataSample = rows.slice(hasHeader ? 1 : 0, 5);
    const maxCols = Math.max(...rows.map(r => r.length));
    for (let c = 0; c < maxCols; c++) {
      if (dataSample.some(r => r[c] && looksLikePhoneSample(r[c]))) {
        phoneCol = c;
        break;
      }
    }
    if (phoneCol === -1) phoneCol = 0;
  }

  if (nameCol === null) {
    const maxCols = Math.max(...rows.map(r => r.length));
    for (let c = 0; c < maxCols; c++) {
      if (c !== phoneCol) {
        nameCol = c;
        break;
      }
    }
  }

  if (refCol === null) {
    const maxCols = Math.max(...rows.map(r => r.length));
    for (let c = 0; c < maxCols; c++) {
      if (c !== phoneCol && c !== nameCol) {
        refCol = c;
        break;
      }
    }
  }

  return { hasHeader, phoneCol, nameCol, refCol };
}

export function extractBatchItemsFromCsv(
  rows: string[][],
  mapping: CsvColumnMapping
): ParsedCsvRowItem[] {
  const startIndex = mapping.hasHeader ? 1 : 0;
  const items: ParsedCsvRowItem[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const phone = (row[mapping.phoneCol] || '').trim();
    const customerName =
      mapping.nameCol !== null ? (row[mapping.nameCol] || '').trim() : '';
    const refField =
      mapping.refCol !== null ? (row[mapping.refCol] || '').trim() : '';

    if (!phone && !customerName && !refField) continue;

    items.push({
      rowNumber: i + 1,
      phone_number: phone,
      customer_name: customerName || undefined,
      reference_field: refField || undefined,
    });
  }

  return items;
}

export function buildSampleCsvContent(): string {
  return [
    'phone_number,customer_name,reference',
    '0712345681,Grace Achieng,BRANCH-NBO-01',
    '0733556612,Peter Kamau,BRANCH-NBO-02',
    '254722889903,Faith Wambui,BRANCH-MSA-01',
    '0712345681,Duplicate Within CSV,BRANCH-NBO-03',
    '0714223346,Carrier Duplicate Test,BRANCH-KSM-01',
  ].join('\n');
}

export function sanitizeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsvFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
