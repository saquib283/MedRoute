/**
 * Afzal Healthcare — Real PDF Text-Stream Medical Bill OCR Service
 * Extracts compressed (/FlateDecode) and uncompressed PDF BT...ET text operators
 * deterministically without external SDKs, falling back transparently on raster scans.
 */

import zlib from 'zlib';
import { SUPPORTED_CURRENCIES as SUPPORTED_CURRENCY_MAP } from '@/lib/currency/currencies';

export type OcrItemCategory =
  | 'SURGERY_OT'
  | 'BED_RENT'
  | 'PHARMACY'
  | 'DIAGNOSTICS'
  | 'CONSULTATION'
  | 'ADMIN_SERVICE';

export interface OcrLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  category: OcrItemCategory;
  pageNumber?: number;
}

export interface PageOcrMetadata {
  pageNumber: number;
  fileName: string;
  itemsFound: number;
  pageSubtotal: number;
}

export interface MultiPageOcrExtractionResult {
  hospitalName?: string;
  invoiceNumber?: string;
  title: string;
  category: string;
  currency: string;
  totalAmount: number;
  items: OcrLineItem[];
  confidenceScore: number;
  extractionMode: 'PDF_TEXT' | 'SCANNED_FALLBACK';
  pageCount: number;
  pages: PageOcrMetadata[];
  fileNames: string[];
  warnings?: string[];
}

export interface OcrInputFile {
  name: string;
  type: string;
  buffer: Buffer;
}

export interface OcrDecompressionBudget {
  remainingBytes: number;
}

const MAX_INFLATE_BYTES = 10 * 1024 * 1024; // 10 MB per-stream decompression guard
export const MAX_TOTAL_INFLATE_BYTES = 25 * 1024 * 1024; // 25 MB cumulative decompression budget per request
const MAX_OCR_LINE_LENGTH = 512;
const MAX_FILE_NAME_LENGTH = 120;
const CONTROL_AND_BIDI_REGEX = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const CURRENCY_CODE_ALTERNATION = Object.keys(SUPPORTED_CURRENCY_MAP)
  .map((code) => code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .sort((a, b) => b.length - a.length)
  .join('|');
const SUPPORTED_CURRENCIES = new RegExp(`\\b(${CURRENCY_CODE_ALTERNATION})\\b`, 'i');
const TRAILING_CURRENCY_ITEM_REGEX = new RegExp(
  `^([\\p{L}][\\p{L}\\p{M}\\p{N}\\s,&()\\/'ʻʼ.-]{3,}?)\\s+(?:${CURRENCY_CODE_ALTERNATION}|[$₹€£₽])\\s*([\\d,]+(?:\\.\\d{1,2})?)\\s*$`,
  'iu'
);
const INVOICE_NUM_REGEX = /\b(?:INV|BILL)(?:[-_A-Z]{0,16}\d[-_A-Z0-9]{0,24})\b/i;
const HOSPITAL_LINE_REGEX =
  /\b[A-Za-z0-9 &.,'-]{0,120}(?:Hospital|Medical Center|Clinic|Institute|Healthcare)\b/i;
const SUMMARY_LINE_PREFIX =
  /^(?:total|sub\s*total|subtotal|grand\s*total|balance|amount\s*due|paid|tax|gst|discount)\b/i;

// Sticky token regexes used with lastIndex to avoid per-character string slicing
const PDF_NAME_STICKY = /\/([^\s()[\]<>\/%]+)/y;
const PDF_TJ_OP_STICKY = /\s*(Tj|'|")/y;
const PDF_TJ_ARRAY_OP_STICKY = /\s*TJ\b/y;
const PDF_NUM_STICKY = /[+-]?(?:\d+\.?\d*|\.\d+)(?=\s|$|\[|\(|\/|<|>)/y;
const PDF_WORD_STICKY = /[^\s()[\]<>\/%]+/y;

function stripControlAndBidiChars(value: string): string {
  return value.replace(CONTROL_AND_BIDI_REGEX, '');
}

function sanitizeOcrFileName(rawName: string): string {
  const base = (rawName || 'upload').split(/[\\/]/).pop() ?? 'upload';
  const cleaned = stripControlAndBidiChars(base).replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'upload';
  return cleaned.length > MAX_FILE_NAME_LENGTH ? cleaned.slice(0, MAX_FILE_NAME_LENGTH) : cleaned;
}

function isWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function findWordToken(text: string, token: string, fromIndex: number): number {
  let idx = text.indexOf(token, fromIndex);
  while (idx !== -1) {
    const beforeOk = idx === 0 || !isWordChar(text.charCodeAt(idx - 1));
    const end = idx + token.length;
    const afterOk = end >= text.length || !isWordChar(text.charCodeAt(end));
    if (beforeOk && afterOk) {
      return idx;
    }
    idx = text.indexOf(token, idx + 1);
  }
  return -1;
}

function extractDelimitedSections(source: string, startMarker: string, endMarker: string): string[] {
  const sections: string[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const startIdx = source.indexOf(startMarker, cursor);
    if (startIdx === -1) break;
    const contentStart = startIdx + startMarker.length;
    const endIdx = source.indexOf(endMarker, contentStart);
    if (endIdx === -1) break;
    sections.push(source.slice(contentStart, endIdx));
    cursor = endIdx + endMarker.length;
  }
  return sections;
}

function unescapePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;

    if (next === 'n') {
      out += '\n';
      i += 1;
    } else if (next === 'r') {
      out += '\r';
      i += 1;
    } else if (next === 't') {
      out += '\t';
      i += 1;
    } else if (next === 'b') {
      out += '\b';
      i += 1;
    } else if (next === 'f') {
      out += '\f';
      i += 1;
    } else if (next === '(' || next === ')' || next === '\\') {
      out += next;
      i += 1;
    } else if (next === '\r') {
      i += raw[i + 2] === '\n' ? 2 : 1;
    } else if (next === '\n') {
      i += 1;
    } else if (/[0-7]/.test(next)) {
      const octalMatch = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/);
      if (octalMatch) {
        out += String.fromCharCode(parseInt(octalMatch[0], 8));
        i += octalMatch[0].length;
      }
    } else {
      out += next;
      i += 1;
    }
  }
  return out;
}

function readBalancedParentheses(source: string, openIndex: number): { text: string; endIndex: number } {
  let depth = 0;
  let content = '';
  let i = openIndex;

  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      if (next !== undefined) {
        content += ch + next;
        i += 2;
        continue;
      }
    }
    if (ch === '(') {
      if (depth > 0) content += ch;
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return { text: unescapePdfLiteral(content), endIndex: i };
      }
      content += ch;
    } else {
      content += ch;
    }
    i += 1;
  }

  return { text: unescapePdfLiteral(content), endIndex: source.length - 1 };
}

function decodeHexToUtf16OrLatin(hexClean: string): string {
  if (!hexClean) return '';
  if (hexClean.length % 4 === 0) {
    let out = '';
    for (let k = 0; k < hexClean.length; k += 4) {
      const code = parseInt(hexClean.slice(k, k + 4), 16);
      if (Number.isFinite(code) && code > 0) {
        out += String.fromCharCode(code);
      }
    }
    return stripControlAndBidiChars(out);
  }
  let out = '';
  for (let k = 0; k < hexClean.length; k += 2) {
    const code = parseInt(hexClean.slice(k, k + 2), 16);
    if (Number.isFinite(code) && code > 0) {
      out += String.fromCharCode(code);
    }
  }
  return stripControlAndBidiChars(out);
}

function parseToUnicodeCMap(cmapText: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!cmapText.includes('begincmap') && !cmapText.includes('beginbf')) {
    return map;
  }

  for (const bfCharSection of extractDelimitedSections(cmapText, 'beginbfchar', 'endbfchar')) {
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = pairRegex.exec(bfCharSection)) !== null) {
      map.set(pairMatch[1].toUpperCase(), decodeHexToUtf16OrLatin(pairMatch[2]));
    }
  }

  for (const bfRangeSection of extractDelimitedSections(cmapText, 'beginbfrange', 'endbfrange')) {
    const rangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:\[([^[\]]*)\]|<([0-9A-Fa-f]+)>)/g;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rangeRegex.exec(bfRangeSection)) !== null) {
      const startHex = rMatch[1];
      const start = parseInt(startHex, 16);
      const end = parseInt(rMatch[2], 16);
      const width = startHex.length;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 2048) {
        continue;
      }
      if (rMatch[3]) {
        const dests = [...rMatch[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((m) => m[1]);
        for (let code = start; code <= end; code += 1) {
          const destHex = dests[code - start];
          if (destHex) {
            const key = code.toString(16).toUpperCase().padStart(width, '0');
            map.set(key, decodeHexToUtf16OrLatin(destHex));
          }
        }
      } else if (rMatch[4]) {
        const dstStart = parseInt(rMatch[4], 16);
        const dstWidth = rMatch[4].length;
        for (let code = start; code <= end; code += 1) {
          const key = code.toString(16).toUpperCase().padStart(width, '0');
          const dstHex = (dstStart + (code - start)).toString(16).toUpperCase().padStart(dstWidth, '0');
          map.set(key, decodeHexToUtf16OrLatin(dstHex));
        }
      }
    }
  }

  return map;
}

function decodePdfHexString(
  hexRaw: string,
  activeMap: Map<string, string> | null,
  fallbackMap: Map<string, string> | null
): string {
  const clean = hexRaw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (!clean) return '';

  const mapToUse = activeMap && activeMap.size > 0 ? activeMap : fallbackMap;
  if (mapToUse && mapToUse.size > 0) {
    let keyWidth = 4;
    for (const key of mapToUse.keys()) {
      keyWidth = key.length;
      break;
    }
    if (clean.length % keyWidth === 0) {
      let decoded = '';
      let mappedAny = false;
      for (let i = 0; i < clean.length; i += keyWidth) {
        const code = clean.slice(i, i + keyWidth);
        const ch = mapToUse.get(code);
        if (ch !== undefined) {
          decoded += ch;
          mappedAny = true;
        }
      }
      if (mappedAny) return decoded;
    }
  }

  // Fallback for direct printable UTF-16BE BOM or ASCII hex literals
  if (clean.startsWith('FEFF') && clean.length >= 8 && clean.length % 4 === 0) {
    return decodeHexToUtf16OrLatin(clean.slice(4));
  }
  if (clean.length % 2 === 0) {
    let ascii = '';
    for (let i = 0; i < clean.length; i += 2) {
      const code = parseInt(clean.slice(i, i + 2), 16);
      if (code >= 0x20 && code <= 0x7e) {
        ascii += String.fromCharCode(code);
      }
    }
    if (ascii.length >= clean.length / 4) return ascii;
  }
  return '';
}

function extractLinesFromContentStream(
  streamText: string,
  fontAliasMaps?: Map<string, Map<string, string>>,
  fallbackCMap?: Map<string, string>
): string[] {
  const lines: string[] = [];
  const blocks: string[] = [];

  let cursor = 0;
  while (cursor < streamText.length) {
    const btIdx = findWordToken(streamText, 'BT', cursor);
    if (btIdx === -1) break;
    const contentStart = btIdx + 2;
    const etIdx = findWordToken(streamText, 'ET', contentStart);
    if (etIdx === -1) break;
    blocks.push(streamText.slice(contentStart, etIdx));
    cursor = etIdx + 2;
  }
  if (blocks.length === 0 && (streamText.includes('Tj') || streamText.includes('TJ'))) {
    blocks.push(streamText);
  }

  for (const block of blocks) {
    let currentLineTokens: string[] = [];
    let currentFontAlias: string | null = null;
    let lastWordName: string | null = null;
    const flushLine = () => {
      const joined = stripControlAndBidiChars(currentLineTokens.join(' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (joined) lines.push(joined);
      currentLineTokens = [];
    };

    let i = 0;
    const len = block.length;
    const recentNumbers: number[] = [];

    while (i < len) {
      const ch = block[i];

      // Skip whitespace
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }

      // Skip PDF comments
      if (ch === '%') {
        const nl = block.indexOf('\n', i);
        i = nl === -1 ? len : nl + 1;
        continue;
      }

      // PDF font resource name e.g. /DejaVuSans-7098 12 Tf
      if (ch === '/') {
        PDF_NAME_STICKY.lastIndex = i;
        const nameMatch = PDF_NAME_STICKY.exec(block);
        if (nameMatch) {
          lastWordName = nameMatch[1];
          i = PDF_NAME_STICKY.lastIndex;
          continue;
        }
      }

      // Hex string literal <...> (not dictionary <<...>>)
      if (ch === '<' && block[i + 1] !== '<') {
        const closeIdx = block.indexOf('>', i + 1);
        const rawHex = closeIdx === -1 ? block.slice(i + 1) : block.slice(i + 1, closeIdx);
        i = closeIdx === -1 ? len : closeIdx + 1;
        const activeMap = currentFontAlias ? fontAliasMaps?.get(currentFontAlias) ?? null : null;
        const text = decodePdfHexString(rawHex, activeMap, fallbackCMap ?? null);
        PDF_TJ_OP_STICKY.lastIndex = i;
        const opMatch = PDF_TJ_OP_STICKY.exec(block);
        if (opMatch) {
          if (opMatch[1] === "'" || opMatch[1] === '"') {
            flushLine();
          }
          if (text.trim()) currentLineTokens.push(text.trim());
          i = PDF_TJ_OP_STICKY.lastIndex;
        } else if (text.trim()) {
          currentLineTokens.push(text.trim());
        }
        continue;
      }

      // String literal (...) followed potentially by Tj, ', or "
      if (ch === '(') {
        const { text, endIndex } = readBalancedParentheses(block, i);
        i = endIndex + 1;
        PDF_TJ_OP_STICKY.lastIndex = i;
        const opMatch = PDF_TJ_OP_STICKY.exec(block);
        if (opMatch) {
          if (opMatch[1] === "'" || opMatch[1] === '"') {
            flushLine();
          }
          if (text.trim()) currentLineTokens.push(text.trim());
          i = PDF_TJ_OP_STICKY.lastIndex;
        } else if (text.trim()) {
          currentLineTokens.push(text.trim());
        }
        continue;
      }

      // Array [...] TJ (literal or hex strings)
      if (ch === '[') {
        let j = i + 1;
        const arrayStrings: string[] = [];
        const activeMap = currentFontAlias ? fontAliasMaps?.get(currentFontAlias) ?? null : null;
        while (j < len && block[j] !== ']') {
          if (block[j] === '(') {
            const { text, endIndex } = readBalancedParentheses(block, j);
            if (text.trim()) arrayStrings.push(text.trim());
            j = endIndex + 1;
          } else if (block[j] === '<' && block[j + 1] !== '<') {
            const closeIdx = block.indexOf('>', j + 1);
            const rawHex = closeIdx === -1 ? block.slice(j + 1) : block.slice(j + 1, closeIdx);
            const decoded = decodePdfHexString(rawHex, activeMap, fallbackCMap ?? null);
            if (decoded.trim()) arrayStrings.push(decoded.trim());
            j = closeIdx === -1 ? len : closeIdx + 1;
          } else {
            j += 1;
          }
        }
        i = j < len ? j + 1 : len;
        PDF_TJ_ARRAY_OP_STICKY.lastIndex = i;
        const tjMatch = PDF_TJ_ARRAY_OP_STICKY.exec(block);
        if (tjMatch) {
          i = PDF_TJ_ARRAY_OP_STICKY.lastIndex;
        }
        if (arrayStrings.length > 0) {
          currentLineTokens.push(arrayStrings.join(' '));
        }
        continue;
      }

      // Numeric token
      PDF_NUM_STICKY.lastIndex = i;
      const numMatch = PDF_NUM_STICKY.exec(block);
      if (numMatch) {
        recentNumbers.push(parseFloat(numMatch[0]));
        if (recentNumbers.length > 8) recentNumbers.shift();
        i = PDF_NUM_STICKY.lastIndex;
        continue;
      }

      // Operator / keyword token
      PDF_WORD_STICKY.lastIndex = i;
      const wordMatch = PDF_WORD_STICKY.exec(block);
      if (wordMatch) {
        const word = wordMatch[0];
        i = PDF_WORD_STICKY.lastIndex;
        if (word === 'Td' || word === 'TD') {
          const dy = recentNumbers.length >= 1 ? recentNumbers[recentNumbers.length - 1] : 0;
          if (Math.abs(dy) > 0.01) {
            flushLine();
          }
          recentNumbers.length = 0;
        } else if (word === 'T*' || word === 'Tm') {
          flushLine();
          recentNumbers.length = 0;
        } else if (word === 'Tf') {
          if (lastWordName) {
            currentFontAlias = lastWordName;
          }
          recentNumbers.length = 0;
        } else if (word === 'TL' || word === 'Tc' || word === 'Tw' || word === 'Tz') {
          recentNumbers.length = 0;
        }
        continue;
      }

      i += 1;
    }

    flushLine();
  }

  return lines;
}

/**
 * Extract readable text lines from an uncompressed or /FlateDecode PDF buffer,
 * including Unicode /ToUnicode CMap hex glyph streams produced by pdf-lib.
 */
export function extractTextFromPdfBuffer(
  buffer: Buffer,
  budget: OcrDecompressionBudget = { remainingBytes: MAX_TOTAL_INFLATE_BYTES }
): string[] {
  if (!buffer || buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return [];
  }

  const rawLatin1 = buffer.toString('latin1');
  const rawStreams: Array<{ dictWindow: string; objId: string | null; text: string }> = [];

  // Map indirect object id -> object header slice (for /ToUnicode and /Resources resolution)
  const objectHeaders = new Map<string, string>();
  const objHeaderRegex = /(\d+)\s+\d+\s+obj\b/g;
  let objMatch: RegExpExecArray | null;
  const objPositions: Array<{ objId: string; start: number }> = [];
  while ((objMatch = objHeaderRegex.exec(rawLatin1)) !== null) {
    objPositions.push({ objId: objMatch[1], start: objMatch.index + objMatch[0].length });
  }
  for (let idx = 0; idx < objPositions.length; idx += 1) {
    const { objId, start } = objPositions[idx];
    const nextLimit = idx + 1 < objPositions.length ? objPositions[idx + 1].start : rawLatin1.length;
    const endObjIdx = rawLatin1.indexOf('endobj', start);
    const streamIdx = rawLatin1.indexOf('stream', start);
    const sliceEnd = Math.min(
      nextLimit,
      endObjIdx !== -1 ? endObjIdx : nextLimit,
      streamIdx !== -1 ? streamIdx : nextLimit
    );
    objectHeaders.set(objId, rawLatin1.slice(start, sliceEnd));
  }

  const findOwningObjId = (offset: number): string | null => {
    let lo = 0;
    let hi = objPositions.length - 1;
    let result = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (objPositions[mid].start <= offset) {
        result = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return result >= 0 ? objPositions[result].objId : null;
  };

  const streamRegex = /stream(?:\r\n|\n|\r)/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const streamStart = match.index + match[0].length;
    const endIdx = rawLatin1.indexOf('endstream', streamStart);
    if (endIdx === -1) break;

    let streamEnd = endIdx;
    if (streamEnd > streamStart && rawLatin1[streamEnd - 1] === '\n') streamEnd -= 1;
    if (streamEnd > streamStart && rawLatin1[streamEnd - 1] === '\r') streamEnd -= 1;

    const dictWindow = rawLatin1.slice(Math.max(0, match.index - 512), match.index);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const hasUnsupportedPredictor = /\/Predictor\s+\d+/.test(dictWindow);

    const rawSlice = buffer.subarray(streamStart, streamEnd);
    let contentText = '';

    if (isFlate && !hasUnsupportedPredictor) {
      if (budget.remainingBytes <= 0) {
        break;
      }
      const streamMaxBytes = Math.min(MAX_INFLATE_BYTES, budget.remainingBytes);
      try {
        const decompressed = zlib.inflateSync(rawSlice, {
          maxOutputLength: streamMaxBytes,
        });
        budget.remainingBytes = Math.max(0, budget.remainingBytes - decompressed.byteLength);
        contentText = decompressed.toString('latin1');
      } catch {
        try {
          const decompressedRaw = zlib.inflateRawSync(rawSlice, {
            maxOutputLength: streamMaxBytes,
          });
          budget.remainingBytes = Math.max(0, budget.remainingBytes - decompressedRaw.byteLength);
          contentText = decompressedRaw.toString('latin1');
        } catch {
          contentText = '';
        }
      }
    } else if (!isFlate) {
      contentText = rawSlice.toString('latin1');
    }

    if (contentText) {
      rawStreams.push({
        dictWindow,
        objId: findOwningObjId(match.index),
        text: contentText,
      });
    }

    streamRegex.lastIndex = endIdx + 'endstream'.length;
  }

  // First pass: extract all ToUnicode CMap tables by stream object ID
  const streamCMaps = new Map<string, Map<string, string>>();
  const fallbackCMap = new Map<string, string>();
  for (const s of rawStreams) {
    if (s.text.includes('begincmap') || s.text.includes('beginbf')) {
      const parsedMap = parseToUnicodeCMap(s.text);
      if (parsedMap.size > 0) {
        if (s.objId) streamCMaps.set(s.objId, parsedMap);
        for (const [k, v] of parsedMap.entries()) {
          if (!fallbackCMap.has(k)) fallbackCMap.set(k, v);
        }
      }
    }
  }

  // Map fontObjId -> CMap and Page Resources fontAlias -> CMap
  const fontObjToCMap = new Map<string, Map<string, string>>();
  const fontAliasMaps = new Map<string, Map<string, string>>();
  for (const [objId, headerText] of objectHeaders.entries()) {
    const toUniMatch = headerText.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    if (toUniMatch) {
      const cmap = streamCMaps.get(toUniMatch[1]);
      if (cmap) fontObjToCMap.set(objId, cmap);
    }
  }
  for (const headerText of objectHeaders.values()) {
    const fontBlockMatch = headerText.match(/\/Font\s*<<([\s\S]*?)>>/);
    if (fontBlockMatch) {
      const aliasRegex = /\/([^\s/]+)\s+(\d+)\s+\d+\s+R/g;
      let aMatch: RegExpExecArray | null;
      while ((aMatch = aliasRegex.exec(fontBlockMatch[1])) !== null) {
        const cmap = fontObjToCMap.get(aMatch[2]);
        if (cmap) fontAliasMaps.set(aMatch[1], cmap);
      }
    }
  }

  // Second pass: decode non-CMap content streams
  const extractedLines: string[] = [];
  for (const s of rawStreams) {
    if (s.text.includes('begincmap')) continue;
    extractedLines.push(...extractLinesFromContentStream(s.text, fontAliasMaps, fallbackCMap));
  }

  return extractedLines;
}

function parseNumericToken(value: string): number {
  const cleaned = value.replace(/,/g, '').trim();
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function classifyOcrCategory(description: string): OcrItemCategory {
  const lower = description.toLowerCase();
  if (/(pharmacy|drug|medication|medicine|antibiotic|anticoagulant|injection|capsule|tablet)/.test(lower)) {
    return 'PHARMACY';
  }
  if (/(surgery|surgical|catheter|ot\b|operating|anesthesia|implant|procedure|theater|theatre)/.test(lower)) {
    return 'SURGERY_OT';
  }
  if (/(bed|ward|icu|ccu|room\s*rent|room\s*charge|suite\s*rent)/.test(lower)) {
    return 'BED_RENT';
  }
  if (/(mri|ct\b|scan|x-ray|xray|pathology|diagnostic|echocardiogram|angiography|ecg|radiology|lab)/.test(lower)) {
    return 'DIAGNOSTICS';
  }
  if (/(consult|doctor|physician|surgeon|round|specialist|evaluation)/.test(lower)) {
    return 'CONSULTATION';
  }
  return 'ADMIN_SERVICE';
}

function parseLineItemFromText(line: string, pageNumber: number): OcrLineItem | null {
  const trimmed = stripControlAndBidiChars(line).trim();
  if (!trimmed || trimmed.length > MAX_OCR_LINE_LENGTH || SUMMARY_LINE_PREFIX.test(trimmed)) {
    return null;
  }

  // Pattern 1: Pipe-delimited -> Description | qty | unitPrice | amount
  const pipeMatch = trimmed.match(
    /^(.+?)\s*\|\s*(\d+)\s*\|\s*(?:[$₹€£]?\s*([\d,]+(?:\.\d{1,2})?))(?:\s*\|\s*(?:[$₹€£]?\s*([\d,]+(?:\.\d{1,2})?)))?\s*$/
  );
  if (pipeMatch) {
    const description = pipeMatch[1].trim();
    const quantity = parseInt(pipeMatch[2], 10);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return null;
    }
    const unitPrice = parseNumericToken(pipeMatch[3]);
    const amount = pipeMatch[4]
      ? parseNumericToken(pipeMatch[4])
      : Math.round(quantity * unitPrice * 100) / 100;
    if (description && amount > 0) {
      return {
        description,
        quantity,
        unitPrice,
        amount,
        category: classifyOcrCategory(description),
        pageNumber,
      };
    }
  }

  // Pattern 2: Multiplication -> Description 2 x 400.00 = 800.00
  const multMatch = trimmed.match(
    /^(.+?)\s+(\d+)\s*[xX×*]\s*(?:[$₹€£]?\s*([\d,]+(?:\.\d{1,2})?))\s*(?:=\s*(?:[$₹€£]?\s*([\d,]+(?:\.\d{1,2})?)))?\s*$/
  );
  if (multMatch) {
    const description = multMatch[1].trim();
    const quantity = parseInt(multMatch[2], 10);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return null;
    }
    const unitPrice = parseNumericToken(multMatch[3]);
    const amount = multMatch[4]
      ? parseNumericToken(multMatch[4])
      : Math.round(quantity * unitPrice * 100) / 100;
    if (description && amount > 0) {
      return {
        description,
        quantity,
        unitPrice,
        amount,
        category: classifyOcrCategory(description),
        pageNumber,
      };
    }
  }

  // Pattern 3: Trailing currency amount -> Description $1,200.00 or Description USD 1,200.00
  const trailingMatch = trimmed.match(TRAILING_CURRENCY_ITEM_REGEX);
  if (trailingMatch) {
    const description = trailingMatch[1].trim();
    const amount = parseNumericToken(trailingMatch[2]);
    if (description && amount > 0 && !/^(?:currency|invoice|bill|date|case)\b/i.test(description)) {
      return {
        description,
        quantity: 1,
        unitPrice: amount,
        amount,
        category: classifyOcrCategory(description),
        pageNumber,
      };
    }
  }

  return null;
}

function isPdfBuffer(file: OcrInputFile): boolean {
  return (
    file.buffer.length >= 5 && file.buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  );
}

/**
 * Parse uploaded medical bill files using real PDF text-stream extraction when available,
 * falling back transparently to editable starter items for raster/image-only scans.
 */
export function parseMultiPageMedicalBillOcr(
  files: OcrInputFile[],
  options?: { budget?: OcrDecompressionBudget }
): MultiPageOcrExtractionResult {
  const budget = options?.budget ?? { remainingBytes: MAX_TOTAL_INFLATE_BYTES };
  const sanitizedFileNames = files.map((f) => sanitizeOcrFileName(f.name));
  let hospitalName: string | undefined;
  let invoiceNumber: string | undefined;
  let currency = 'USD';
  let currencyExplicitlyMatched = false;
  let currencyInferred = false;

  const extractedItems: OcrLineItem[] = [];
  const pageItemsMap = new Map<number, OcrLineItem[]>();

  files.forEach((file, idx) => {
    const pageNumber = idx + 1;
    const currentPageItems: OcrLineItem[] = [];

    if (isPdfBuffer(file)) {
      const lines = extractTextFromPdfBuffer(file.buffer, budget);
      for (const line of lines) {
        if (!invoiceNumber) {
          const invMatch = line.slice(0, 200).match(INVOICE_NUM_REGEX);
          if (invMatch) {
            invoiceNumber = invMatch[0].toUpperCase();
          }
        }

        const currMatch = line.slice(0, 200).match(SUPPORTED_CURRENCIES);
        if (currMatch && !currencyExplicitlyMatched) {
          if (/currency/i.test(line)) {
            currency = currMatch[1].toUpperCase();
            currencyExplicitlyMatched = true;
          } else if (!currencyInferred) {
            currency = currMatch[1].toUpperCase();
            currencyInferred = true;
          }
        }

        if (
          !hospitalName &&
          !/^AFZAL HEALTHCARE - OFFICIAL/i.test(line) &&
          !/^Verified by Afzal Healthcare/i.test(line)
        ) {
          const hospMatch = line.slice(0, 200).match(HOSPITAL_LINE_REGEX);
          if (hospMatch) {
            hospitalName = hospMatch[0].trim();
          }
        }

        const parsedItem = parseLineItemFromText(line, pageNumber);
        if (parsedItem) {
          currentPageItems.push(parsedItem);
          extractedItems.push(parsedItem);
        }
      }
    }

    pageItemsMap.set(pageNumber, currentPageItems);
  });

  if (extractedItems.length >= 1) {
    const pages: PageOcrMetadata[] = files.map((_file, idx) => {
      const pageNumber = idx + 1;
      const pageItems = pageItemsMap.get(pageNumber) ?? [];
      const pageSubtotal = Math.round(
        pageItems.reduce((sum, item) => sum + item.amount, 0) * 100
      ) / 100;
      return {
        pageNumber,
        fileName: sanitizedFileNames[idx],
        itemsFound: pageItems.length,
        pageSubtotal,
      };
    });

    const totalAmount = Math.round(
      extractedItems.reduce((sum, item) => sum + item.amount, 0) * 100
    ) / 100;

    const warnings: string[] = [];
    let mathMismatchCount = 0;
    for (const item of extractedItems) {
      const expected = Math.round(item.quantity * item.unitPrice * 100) / 100;
      if (Math.abs(expected - item.amount) > 0.02) {
        mathMismatchCount += 1;
        warnings.push(
          `Line "${item.description.slice(0, 60)}" math mismatch: ${item.quantity} x ${item.unitPrice.toFixed(2)} = ${expected.toFixed(2)}, parsed ${item.amount.toFixed(2)}.`
        );
      }
    }

    if (!currencyExplicitlyMatched) {
      warnings.push(
        currencyInferred
          ? `Currency (${currency}) was inferred rather than explicitly labelled; please verify.`
          : 'Currency was not detected and defaulted to USD; please verify.'
      );
    }
    if (!invoiceNumber) {
      warnings.push('Invoice number was not detected; please enter it manually if available.');
    }
    if (!hospitalName) {
      warnings.push('Hospital name was not detected; please verify the provider.');
    }
    const emptyPages = pages.filter((p) => p.itemsFound === 0).map((p) => p.pageNumber);
    if (emptyPages.length > 0) {
      warnings.push(
        `No itemized charges were extracted from page(s): ${emptyPages.join(', ')}.`
      );
    }
    if (budget.remainingBytes <= 0) {
      warnings.push(
        'PDF decompression budget was reached; some embedded content may have been skipped.'
      );
    }

    let score = 0.55;
    if (hospitalName) score += 0.1;
    if (invoiceNumber) score += 0.1;
    if (currencyExplicitlyMatched) {
      score += 0.08;
    } else if (currencyInferred) {
      score += 0.03;
    }
    if (mathMismatchCount === 0) {
      score += 0.07;
    } else {
      score -= Math.min(0.25, mathMismatchCount * 0.08);
    }
    if (emptyPages.length === 0) {
      score += 0.05;
    } else {
      score -= 0.05;
    }
    if (budget.remainingBytes <= 0) {
      score -= 0.1;
    }
    const confidenceScore = Math.round(Math.min(0.95, Math.max(0.35, score)) * 100) / 100;

    return {
      hospitalName,
      invoiceNumber,
      title: hospitalName
        ? `${hospitalName} Medical Invoice${invoiceNumber ? ` (${invoiceNumber})` : ''}`
        : `Extracted Hospital Invoice${invoiceNumber ? ` (${invoiceNumber})` : ''}`,
      category: 'HOSPITAL_SURGERY',
      currency,
      totalAmount,
      items: extractedItems,
      confidenceScore,
      extractionMode: 'PDF_TEXT',
      pageCount: files.length,
      pages,
      fileNames: sanitizedFileNames,
      warnings,
    };
  }

  // Transparent raster/image fallback: provide editable starter items per page
  const fallbackItems: OcrLineItem[] = files.map((_file, idx) => ({
    description: `Scanned Page ${idx + 1} (${sanitizedFileNames[idx]}) — Enter Charge Description`,
    quantity: 1,
    unitPrice: 0,
    amount: 0,
    category: 'ADMIN_SERVICE',
    pageNumber: idx + 1,
  }));

  const fallbackPages: PageOcrMetadata[] = files.map((_file, idx) => ({
    pageNumber: idx + 1,
    fileName: sanitizedFileNames[idx],
    itemsFound: 1,
    pageSubtotal: 0,
  }));

  const fallbackWarnings: string[] = [
    'No extractable PDF text layer was found; enter and verify itemized charges manually.',
  ];
  if (budget.remainingBytes <= 0) {
    fallbackWarnings.push(
      'PDF decompression budget was reached; some embedded content may have been skipped.'
    );
  }

  return {
    hospitalName,
    invoiceNumber,
    title: 'Scanned Medical Invoice (Verify Line Items)',
    category: 'HOSPITAL_SURGERY',
    currency,
    totalAmount: 0,
    items: fallbackItems,
    confidenceScore: 0.35,
    extractionMode: 'SCANNED_FALLBACK',
    pageCount: files.length,
    pages: fallbackPages,
    fileNames: sanitizedFileNames,
    warnings: fallbackWarnings,
  };
}
