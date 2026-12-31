import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  Content,
  Dialog,
  Notice,
  RowsField,
  SettingRow,
  SettingRows,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { mostTestAddresses, readTestAddress } from '../../../server/src/test-addresses.ts';
import type { TestModeSettings } from '../../../server/src/test-mode-routes.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { errorsFor, Names } from './general-settings.tsx';
import { SettingDialog } from './setting-dialog.tsx';
import { SettingsPage } from './settings-pages.tsx';

type Task = 'on' | 'off' | 'addresses' | 'data';

/** Who can get email while someone tries things out. Only for administrators. */
export function TestModePage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(words);
  const settings = useApi<TestModeSettings>('/test-mode');
  const [task, setTask] = useState<Task>();
  return (
    <SettingsPage of="email" intro={text.testModeIntro}>
      <Content {...settings} kind="form">
        {(data) => {
          const { isOn, addresses, sendsData, inEnv } = data;
          const edit = (task: Task) => (inEnv ? undefined : () => setTask(task));
          const dialog = {
            data,
            onClose: () => setTask(undefined),
            onSaved: () => {
              settings.reload();
              // For the bar above every screen.
              reloadSession();
            },
          };
          return (
            <>
              <SettingRows>
                <SettingRow
                  name={text.testMode}
                  value={isOn ? text.isOn : text.isOff}
                  env={inEnv ? 'TEST_MODE' : undefined}
                  onEdit={edit(isOn ? 'off' : 'on')}
                />
                <SettingRow
                  name={text.testAddresses}
                  value={<Names names={addresses} none={text.noTestAddresses} />}
                  env={inEnv ? 'TEST_MODE_ADDRESSES' : undefined}
                  onEdit={edit('addresses')}
                />
                <SettingRow
                  name={text.testData}
                  note={text.testDataNote}
                  value={sendsData ? text.testDataOn : text.testDataOff}
                  env={inEnv ? 'TEST_MODE_SEND_DATA' : undefined}
                  onEdit={edit('data')}
                />
              </SettingRows>
              {task === 'on' && <OnDialog {...dialog} />}
              {task === 'off' && <OffDialog {...dialog} />}
              {task === 'addresses' && <AddressesDialog {...dialog} />}
              {task === 'data' && <DataDialog {...dialog} />}
            </>
          );
        }}
      </Content>
    </SettingsPage>
  );
}

interface DialogProps {
  data: TestModeSettings;
  onClose: () => void;
  onSaved: () => void;
}

type Change = Partial<Pick<TestModeSettings, 'isOn' | 'addresses' | 'sendsData'>> & {
  pause?: boolean;
};

function useSave({ isOn, addresses, sendsData, version }: TestModeSettings) {
  const text = useWords(words);
  const task = useTask();
  return {
    ...task,
    save: ({ addresses: rows = addresses, ...change }: Change) =>
      task.run(() =>
        api('/test-mode', {
          method: 'PUT',
          json: { isOn, sendsData, version, ...change, addresses: rows.join('\n') },
          reason: { text: text.reasonTestMode, action: text.save },
        }),
      ),
  };
}

/** The list, with the address of whoever sets it up already in it. */
function useAddresses({ addresses, version }: TestModeSettings) {
  const text = useWords(words);
  const { email } = useUser();
  const saved = version === 0 ? [email] : addresses;
  const [rows, setRows] = useState(saved);
  const [wrong, setWrong] = useState<number[]>([]);
  const filled = rows.map((row) => row.trim()).filter(Boolean);
  return {
    filled,
    isSame: filled.join() === addresses.join(),
    /** Whether every row is right. It marks the others. */
    check() {
      const wrong = rows.flatMap((row, index) =>
        row.trim() && !readTestAddress(row) ? index : [],
      );
      setWrong(wrong);
      return !wrong.length;
    },
    field: (
      <RowsField
        label={text.testAddresses}
        hint={text.testAddressesHint}
        rowLabel={text.testAddress}
        addLabel={text.addTestAddress}
        most={mostTestAddresses}
        rows={rows}
        rowErrors={errorsFor(wrong, text.notTestAddress)}
        onChange={(rows) => {
          setWrong([]);
          setRows(rows);
        }}
      />
    ),
  };
}

function AddressesDialog({ data, ...props }: DialogProps) {
  const text = useWords(words);
  const { busy, problem, save } = useSave(data);
  const { filled, isSame, check, field } = useAddresses(data);
  return (
    <SettingDialog
      {...props}
      title={text.testAddresses}
      draft={{
        ...{ busy, problem, isSame, fields: field },
        save: async () => check() && save({ addresses: filled }),
      }}
    />
  );
}

function DataDialog({ data, ...props }: DialogProps) {
  const text = useWords(words);
  const { busy, problem, save } = useSave(data);
  const [sendsData, setSendsData] = useState(data.sendsData);
  return (
    <SettingDialog
      {...props}
      title={text.testData}
      draft={{
        ...{ busy, problem, isSame: sendsData === data.sendsData },
        save: () => save({ sendsData }),
        fields: (
          <Checkbox
            label={text.testDataLabel}
            hint={text.testDataHint}
            checked={sendsData}
            onChange={({ target }) => setSendsData(target.checked)}
          />
        ),
      }}
    />
  );
}

function OnDialog({ data, onClose, onSaved }: DialogProps) {
  const text = useWords(words);
  const { busy, problem, save } = useSave(data);
  const { filled, check, field } = useAddresses(data);
  async function turnOn() {
    if (check() && (await save({ isOn: true, addresses: filled }))) {
      toast({ title: text.saved });
      onClose();
      onSaved();
    }
  }
  return (
    <Dialog
      large
      open
      title={text.turnOnTest}
      intro={text.turnOnTestText}
      onClose={onClose}
      onSubmit={() => void turnOn()}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.turnOn}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      {field}
    </Dialog>
  );
}

/** Says what would go on for real people, and pauses that first unless someone chooses otherwise. */
function OffDialog({ data, onClose, onSaved }: DialogProps) {
  const text = useWords(words);
  const { number } = useLanguage();
  const { busy, problem, save } = useSave(data);
  const [pause, setPause] = useState(true);
  const { campaigns, broadcasts } = data.running;
  async function turnOff() {
    if (await save({ isOn: false, pause })) {
      toast({ title: text.saved });
      onClose();
      onSaved();
    }
  }
  return (
    <Dialog
      large
      open
      title={text.turnOffTest}
      intro={text.turnOffTestText}
      onClose={onClose}
      onSubmit={() => void turnOff()}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.turnOff}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      {campaigns + broadcasts > 0 && (
        <>
          <p>{text.stillRunning(number(campaigns), number(broadcasts))}</p>
          <Checkbox
            label={text.pauseFirst}
            hint={text.pauseFirstHint}
            checked={pause}
            onChange={({ target }) => setPause(target.checked)}
          />
        </>
      )}
    </Dialog>
  );
}
