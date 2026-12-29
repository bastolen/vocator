import type { ContactField } from './contact-fields.ts';

export const samples: Record<
  Exclude<ContactField['type'], 'choice' | 'choices' | 'number'>,
  string
> = {
  text: 'Example',
  'long-text': 'An example of a longer text.',
  date: '17 May 1990',
  'date-time': '17 May 2026, 14:30',
  'yes-no': 'Yes',
  email: 'noor@example.com',
  phone: '+31 20 794 0000',
  url: 'https://example.com',
};

/** An example for a type of field without options. */
export const sampleOf = (type: ContactField['type']) =>
  type === 'number' ? '5' : type === 'choice' || type === 'choices' ? '' : samples[type];
