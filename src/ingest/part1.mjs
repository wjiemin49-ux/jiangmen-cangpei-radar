const COLUMNS = Object.freeze(["场景", "到达时间_北京时间", "原号", "版本", "短消息"]);
const MAX_INPUT_BYTES = 1024 * 1024;
const FORMAT = Object.freeze({
  delimiter: ",",
  dynamicTyping: false,
  download: false,
  worker: false,
  comments: false,
  fastMode: false,
});

function failure(code, row, detail) {
  return Object.assign(new Error(`CSV 第 ${row} 行：${detail}`), { row, code });
}

function invoke(parse, text, options, row) {
  try {
    return parse(text, options);
  } catch (error) {
    if (error instanceof Error && Number.isInteger(error.row)) throw error;
    throw failure("CSV_PARSER", row(), "注入的 CSV 解析器未能读取文本");
  }
}

function checkHeader(values, row) {
  const missing = COLUMNS.filter((name) => !values.includes(name));
  if (values.length !== COLUMNS.length || missing.length) {
    const detail = missing.length ? `表头缺列：${missing.join("、")}` : "表头须正好五列";
    throw failure("CSV_HEADER", row, detail);
  }
}

/**
 * Synchronously read UTF-8 CSV text using injected Papa.parse.
 * row is the 1-based physical start line of the record, not an index in data.
 * Column names and cell values are unchanged; caller owns record-count and value rules.
 */
export function readRows(text, parse) {
  if (text == null) throw failure("CSV_MISSING", 1, "未提供批次文件");
  if (typeof text !== "string") throw failure("CSV_INPUT", 1, "批次必须是 UTF-8 文本");
  if (text.length > MAX_INPUT_BYTES || new TextEncoder().encode(text).byteLength > MAX_INPUT_BYTES) {
    throw failure("CSV_SIZE", 1, "批次不得超过 1 MiB（UTF-8 字节）");
  }
  if (typeof parse !== "function") throw failure("CSV_PARSER", 1, "缺少 Papa.parse");

  // Papa strips one leading BOM before computing cursor. Use that view for
  // line numbers, but pass the untouched original string to both parse calls.
  const cursorText = text.startsWith("\uFEFF") ? text.slice(1) : text;
  let cursor = 0;
  let line = 1;
  let headerLine = null;
  const physicalRows = [];
  invoke(parse, text, {
    ...FORMAT,
    header: false,
    skipEmptyLines: false,
    step(result) {
      const start = line;
      const end = result?.meta?.cursor;
      if (!Array.isArray(result?.data) || !Array.isArray(result?.errors) ||
          !Number.isInteger(end) || end < cursor || end > cursorText.length ||
          (end === cursor && end !== cursorText.length)) {
        throw failure("CSV_PARSER", start, "解析器没有给出有效的原文行坐标");
      }
      const segment = cursorText.slice(cursor, end);
      cursor = end;
      line += (segment.match(/\r\n|\n|\r/g) ?? []).length;
      if (result.errors.length) throw failure("CSV_SYNTAX", start, "引号或分隔符格式有误");
      const values = result.data;
      // A physically blank line is allowed. A quoted one-cell record ("")
      // is not blank input and may not silently disappear with skipEmptyLines.
      if (values.length === 1 && values[0] === "" && /^(?:\r\n|\n|\r)?$/.test(segment)) return;
      if (headerLine === null) {
        checkHeader(values, start);
        headerLine = start;
      } else {
        if (values.length !== COLUMNS.length) {
          throw failure("CSV_COLUMNS", start, `应有 5 列，实际 ${values.length} 列`);
        }
        physicalRows.push(start);
      }
    },
  }, () => line);
  if (cursor !== cursorText.length) {
    throw failure("CSV_PARSER", line, "解析器未遍历完原文");
  }
  if (headerLine === null) throw failure("CSV_HEADER", 1, "缺少五列表头");

  const result = invoke(parse, text, {
    ...FORMAT,
    header: true,
    skipEmptyLines: true,
  }, () => headerLine);
  if (!Array.isArray(result?.meta?.fields) || !Array.isArray(result?.errors) ||
      !Array.isArray(result?.data)) {
    throw failure("CSV_PARSER", headerLine, "解析器未返回同步表格");
  }
  checkHeader(result.meta.fields, headerLine);
  if (result.errors.length) {
    const error = result.errors[0];
    throw failure(error.type === "FieldMismatch" ? "CSV_COLUMNS" : "CSV_SYNTAX",
      physicalRows[error.row] ?? headerLine, "CSV 解析失败");
  }
  if (result.data.length !== physicalRows.length) {
    throw failure("CSV_PARSER", headerLine, "两次解析的记录数不一致");
  }
  return Array.from(result.data, (entry, index) => {
    const row = physicalRows[index];
    if (entry === null || typeof entry !== "object" || Object.keys(entry).length !== COLUMNS.length ||
        COLUMNS.some((name) => !Object.hasOwn(entry, name) || typeof entry[name] !== "string")) {
      throw failure("CSV_COLUMNS", row, "必须有五个原始文本单元格");
    }
    const record = Object.fromEntries(COLUMNS.map((name) => [name, entry[name]]));
    return { row, record };
  });
}
