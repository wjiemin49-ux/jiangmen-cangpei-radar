import { readRows } from './part1.mjs';
import { validateRows } from './part2.mjs';
import { createParseCsv } from './part3.mjs';

export const parseCsv = createParseCsv(readRows, validateRows);
