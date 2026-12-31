import { expect, test } from 'vitest';

import { checkPdf, isPdf } from './pdf-file.ts';
import { pdfBytes } from './picture-limits.ts';
import { makePdf, packObjects } from './testing-pdf.ts';

const refusal = (file: Buffer) => {
  try {
    checkPdf(file);
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
};

test('a normal PDF stays as it is', () => {
  const file = makePdf('/Lang (en)', packObjects('5 0 <</Type /Font /Name /JSmith>>'));
  expect(isPdf(file)).toBe(true);
  expect(checkPdf(file).data).toBe(file);
  expect(isPdf(Buffer.from('<html>%PDF-1.7'))).toBe(false);
});

test('a PDF with a script or a program is refused, also when it is hidden', () => {
  for (const script of [
    '/OpenAction <</S /JavaScript /JS (app.alert(1))>>',
    '/OpenAction <</S/J#61vaScript/J#53(x)>>',
    '/OpenAction <</S /Launch /F (calc.exe)>>',
  ]) {
    expect(refusal(makePdf(script)), script).toBe('pdf-script');
    expect(refusal(makePdf('', packObjects(`5 0 <<${script}>>`))), script).toBe('pdf-script');
  }
});

test('a PDF that is not complete, too large or closed is refused', () => {
  const whole = makePdf('', packObjects('5 0 <<>>'));
  expect(refusal(whole.subarray(0, -40))).toBe('broken-file');
  expect(refusal(Buffer.from('%PDF-1.7 <html><script>alert(1)</script>'))).toBe('broken-file');
  expect(refusal(makePdf('', packObjects('', Buffer.from('not packed'))))).toBe('pdf-locked');
  expect(refusal(Buffer.alloc(pdfBytes + 1))).toBe('pdf-too-large');
});

test('a small PDF that unpacks to gigabytes is refused', () => {
  const large = packObjects(' '.repeat(101 * 1024 * 1024));
  expect(refusal(makePdf('', large))).toBe('pdf-locked');
});
