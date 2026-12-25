import { Buffer } from 'node:buffer';

const MAX_CSV_BYTES = 1024 * 1024;

function inputError(message, row) {
  const error = new Error(message);
  error.row = row;
  return error;
}

// 0 identifies a batch-level error; CSV rows use the numbering owned by readRows.
export function createParseCsv(readRows, validateRows) {
  if (typeof readRows !== 'function' || typeof validateRows !== 'function') {
    throw new TypeError('Both CSV pipeline stages are required');
  }

  return function parseCsv(text, parse) {
    if (typeof text !== 'string') {
      throw inputError('Expected CSV text; no file or non-text input is not an empty batch', 0);
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_CSV_BYTES) {
      throw inputError('CSV exceeds 1 MiB (UTF-8)', 0);
    }
    if (text.trim() === '') {
      throw inputError('Missing CSV header', 1);
    }
    if (typeof parse !== 'function') {
      throw inputError('Missing injected Papa.parse function', 0);
    }

    // Do not sort, deduplicate, hide row numbers or release a partial batch.
    return validateRows(readRows(text, parse));
  };
}
