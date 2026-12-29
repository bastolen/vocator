import { MegaphoneIcon, PlusIcon } from '@phosphor-icons/react';

import {
  Button,
  Field,
  FieldGroup,
  IconTile,
  LanguageProvider,
  List,
  ListItem,
  Notice,
  Page,
  Person,
  Section,
  Status,
  Steps,
  Table,
  TextArea,
} from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const people = [
  { id: '1', name: 'ليلى حسن', email: 'layla@example.com', city: 'أمستردام' },
  { id: '2', name: 'Sanne de Wit', email: 'sanne@example.com', city: 'أوترخت' },
];

/**
 * A screen in Arabic, to see how the components look from right to left.
 *
 * - The layout, the arrows and the arrow keys turn around by themselves.
 * - Names, email addresses and code keep their own direction, also in the middle of Arabic text.
 * - Vocator has no Arabic translation yet, so the words that components bring along are English here.
 */
const meta = preview.meta({
  title: 'In use/RightToLeft',
  parameters: { wide: true },
});

export const Examples = meta.story(function Example() {
  return (
    <LanguageProvider language="en" direction="rtl">
      <div dir="rtl" lang="ar">
        <Page
          title="الحملات"
          intro="أرسل الرسالة المناسبة في الوقت المناسب."
          back="/"
          actions={<Button icon={PlusIcon}>حملة جديدة</Button>}
        >
          <Notice tone="wait" title="الدورة ممتلئة.">
            ما زالت الحملة تدعو الناس إليها.
          </Notice>
          <Steps label="الخطوات" steps={['الجمهور', 'الرسالة', 'الإرسال']} current={1} />
          <List>
            <ListItem
              before={<IconTile icon={MegaphoneIcon} />}
              title="دعوة الربيع"
              detail="hello@example.com"
              after={<Status tone="good">نشطة</Status>}
              to="/"
            />
          </List>
          <Section title="الأشخاص">
            <Table
              label="الأشخاص"
              rows={people}
              rowId={(person) => person.id}
              columns={[
                {
                  id: 'name',
                  title: 'الاسم',
                  cell: ({ name, email }) => <Person name={name} detail={email} />,
                },
                { id: 'city', title: 'المدينة', cell: ({ city }) => city },
              ]}
            />
          </Section>
          <FieldGroup title="الإعدادات">
            <Field label="عنوان الرد" type="email" defaultValue="hello@example.com" />
            <TextArea label="ملاحظة" defaultValue="مرحبًا بالجميع" />
          </FieldGroup>
        </Page>
      </div>
    </LanguageProvider>
  );
});
