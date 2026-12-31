import sharp from 'sharp';

import { addFile } from '../../files.ts';
import { addMediaFile, placeFor } from '../../media-files.ts';
import { past, pick, random, type Tool } from '../tool.ts';

const pictures = ['Bowl', 'Open day', 'Summer sale', 'Kiln', 'Studio', 'Glaze', 'Teachers'];
const documents = ['Price list', 'Course programme', 'Map of the studio', 'House rules'];
const colors = ['#2f6f5e', '#c8553d', '#f28f3b', '#588b8b', '#6b4e71', '#e0b04c'];
const sizes = [
  [600, 400],
  [500, 500],
  [600, 315],
  [450, 600],
] as const;

export default {
  title: 'Files',
  description: 'Pictures and PDFs in the library.',
  order: 4.5,
  count: 12,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    for (let n = 0; n < count; n++) {
      const isPdf = n % 4 === 3;
      const name = pick(isPdf ? documents : pictures);
      const [width, height] = pick(sizes);
      const picture = pick(['jpg', 'png'] as const);
      const type = isPdf ? 'pdf' : picture;
      const data = isPdf ? makePdf(name) : await makePicture(width, height, picture);
      const stored = placeFor(type);
      await addFile(stored, data);
      const { id } = await db.transaction().execute((transaction) =>
        addMediaFile(transaction, {
          ...{ name, type, stored, size: data.length, ...(!isPdf && { width, height }) },
          createdBy: makers.length ? pick(makers).id : null,
        }),
      );
      const alt = isPdf || n % 3 === 1 ? '' : `${name}, in our studio`;
      await db
        .updateTable('mediaFiles')
        .set({ alt, createdAt: past() })
        .where('id', '=', id)
        .execute();
    }
  },
} satisfies Tool;

/** A few squares in the colors of the studio. */
async function makePicture(width: number, height: number, type: 'jpg' | 'png') {
  const square = (background: string) => {
    const size = 80 + random(Math.min(width, height) / 2);
    return {
      input: { create: { width: size, height: size, channels: 3 as const, background } },
      ...{ left: random(width - size), top: random(height - size) },
    };
  };
  const picture = sharp({ create: { width, height, channels: 3, background: '#efe8dc' } });
  return picture
    .composite(Array.from({ length: 7 }, () => square(pick(colors))))
    .toFormat(type === 'jpg' ? 'jpeg' : 'png')
    .toBuffer();
}

/** One page with its title on it. */
function makePdf(title: string) {
  const words = `BT /F1 28 Tf 60 760 Td (${title}) Tj ET`;
  const objects = [
    '<</Type /Catalog /Pages 2 0 R>>',
    '<</Type /Pages /Kids [3 0 R] /Count 1>>',
    '<</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources <</Font <</F1 5 0 R>>>>>>',
    `<</Length ${words.length}>> stream\n${words}\nendstream`,
    '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>',
  ];
  let pdf = '%PDF-1.4\n';
  const places = objects.map((object, n) => {
    const at = pdf.length;
    pdf += `${n + 1} 0 obj ${object} endobj\n`;
    return `${String(at).padStart(10, '0')} 00000 n \n`;
  });
  const table = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${places.join('')}`;
  return Buffer.from(`${pdf}trailer <</Size 6 /Root 1 0 R>>\nstartxref\n${table}\n%%EOF\n`);
}
