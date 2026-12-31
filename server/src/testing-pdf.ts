import { deflateSync } from 'node:zlib';

/** A small PDF of one empty page, with something extra in its first object. */
export const makePdf = (extra = '', objects = '') =>
  Buffer.from(
    `%PDF-1.7
1 0 obj <</Type /Catalog /Pages 2 0 R ${extra}>> endobj
2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj
3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200]>> endobj
${objects}
trailer <</Root 1 0 R>>
%%EOF
`,
    'latin1',
  );

/** Objects that are packed together, as most programs write them. */
export const packObjects = (text: string, data = deflateSync(text)) =>
  `4 0 obj <</Type /ObjStm /Filter /FlateDecode /Length ${data.length}>> stream\n${data.toString('latin1')}\nendstream endobj`;
