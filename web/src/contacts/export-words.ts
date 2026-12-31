import { plural } from '@vocator/ui-kit';

const en = {
  export: 'Export',
  title: 'Export contacts',
  columns: 'Columns',
  columnsNeeded: 'Choose at least one column.',
  allColumns: 'Choose all columns',
  noColumns: 'Choose none',
  vocatorId: 'Vocator ID',
  vocatorIdHint: 'With this column, an import can find the same contacts again',
  choices: 'Fields with options',
  labels: 'Labels',
  labelsHint: 'What people read, such as Netherlands',
  values: 'Values',
  valuesHint: 'The code for other systems, such as NL',
  both: 'Both',
  bothHint: 'The values get a column of their own',
  /** The title of the second column. */
  valueOf: (field: string) => `${field} (value)`,
  /** The column with the level of a score. */
  level: (score: string) => `${score} (level)`,
  format: 'Kind of file',
  csv: 'CSV, for a spreadsheet',
  notForPlugins: 'Sensitive fields do not go to a plugin, so you cannot choose them here.',
  inTimeline: 'The timeline of every contact will say that you exported it.',
  download: (count: number, shown: string) =>
    plural('en', count, { one: 'Download 1 contact', other: `Download ${shown} contacts` }),
  reason: (count: number, shown: string) =>
    plural('en', count, { one: 'download 1 contact', other: `download ${shown} contacts` }),
  busy: 'Vocator is making the file. Keep this open until it is ready.',
  done: 'The file is downloaded',
  failed: 'The download stopped before the file was complete, so there is no file. Try again.',
};

const nl: typeof en = {
  export: 'Exporteren',
  title: 'Contacten exporteren',
  columns: 'Kolommen',
  columnsNeeded: 'Kies minstens één kolom.',
  allColumns: 'Alle kolommen kiezen',
  noColumns: 'Geen kiezen',
  vocatorId: 'Vocator-ID',
  vocatorIdHint: 'Met deze kolom vindt een import dezelfde contacten terug',
  choices: 'Velden met opties',
  labels: 'Labels',
  labelsHint: 'Wat mensen lezen, zoals Nederland',
  values: 'Waarden',
  valuesHint: 'De code voor andere systemen, zoals NL',
  both: 'Allebei',
  bothHint: 'De waarden krijgen een eigen kolom',
  valueOf: (field) => `${field} (waarde)`,
  level: (score) => `${score} (niveau)`,
  format: 'Soort bestand',
  csv: 'CSV, voor een spreadsheet',
  notForPlugins: 'Gevoelige velden gaan niet naar een plugin, dus je kunt ze hier niet kiezen.',
  inTimeline: 'In de tijdlijn van elk contact komt te staan dat je het hebt geëxporteerd.',
  download: (count, shown) =>
    plural('nl', count, { one: '1 contact downloaden', other: `${shown} contacten downloaden` }),
  reason: (count, shown) =>
    plural('nl', count, {
      one: '1 contact te downloaden',
      other: `${shown} contacten te downloaden`,
    }),
  busy: 'Vocator maakt het bestand. Houd dit open tot het klaar is.',
  done: 'Het bestand is gedownload',
  failed:
    'De download stopte voordat het bestand compleet was, dus er is geen bestand. Probeer het opnieuw.',
};

export const exportWords = { en, nl };
