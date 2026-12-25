const MAX_ROWS = 1000;
const MAX_TEXT_CHARACTERS = 2000;

function rowError(row, reason) {
  const error = new Error('CSV 第 ' + row + ' 行：' + reason);
  error.row = row;
  return error;
}

function isRowNumber(row) {
  return Number.isSafeInteger(row) && row >= 1;
}

function requiredString(value, row, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw rowError(row, field + ' 必须是非空字符串');
  }
  return value;
}

function parseVersion(value, row) {
  if (typeof value !== 'string' || value.length === 0 || /[^0-9]/u.test(value)) {
    throw rowError(row, '版本必须是正整数');
  }
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw rowError(row, '版本必须是可精确表示的正整数');
  }
  return version;
}

function normalizeBeijingTime(value, row) {
  const pattern = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2})|T(\d{2}):(\d{2}):(\d{2})\+08:00)$/u;
  const hit = typeof value === 'string' ? pattern.exec(value) : null;
  if (!hit || hit[0] !== value) {
    throw rowError(row, '到达时间_北京时间 格式有误，仅接受北京时间或明确的 +08:00');
  }
  const [, yyyy, mm, dd, wallH, wallM, isoH, isoM, isoS] = hit;
  const hh = wallH ?? isoH;
  const min = wallM ?? isoM;
  const sec = isoS ?? '00';
  const year = Number(yyyy);
  const month = Number(mm);
  const day = Number(dd);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const maxDay = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (year < 1 || !maxDay || day < 1 || day > maxDay ||
      Number(hh) > 23 || Number(min) > 59 || Number(sec) > 59) {
    throw rowError(row, '到达时间_北京时间 不是有效日历时间');
  }
  return yyyy + '-' + mm + '-' + dd + 'T' + hh + ':' + min + ':' + sec + '+08:00';
}

// Input is the shape returned by part1's readRows. Part1 checks the UTF-8
// byte budget before parsing; the independent parsed-record budget is here.
export function validateRows(rows) {
  if (!Array.isArray(rows)) {
    throw rowError(1, '缺少记录批次；合法空批必须为数组');
  }
  if (rows.length > MAX_ROWS) {
    const row = rows[MAX_ROWS]?.row;
    throw rowError(isRowNumber(row) ? row : MAX_ROWS + 2, '最多 1000 条数据记录');
  }

  const events = [];
  for (let index = 0; index < rows.length; index += 1) {
    const entry = rows[index];
    if (!isRowNumber(entry?.row)) {
      throw rowError(index + 2, '缺少有效的 CSV 记录首行行号');
    }
    const {row, record} = entry;
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw rowError(row, '缺少记录列');
    }

    const source = requiredString(record['场景'], row, '场景');
    const id = requiredString(record['原号'], row, '原号');
    const version = parseVersion(record['版本'], row);
    const at = normalizeBeijingTime(record['到达时间_北京时间'], row);
    const text = requiredString(record['短消息'], row, '短消息');
    let length = 0;
    for (const _ of text) {
      if (++length > MAX_TEXT_CHARACTERS) {
        throw rowError(row, '短消息最多 2000 个 Unicode 字符');
      }
    }
    events.push({source, id, version, at, text});
  }
  return events;
}
