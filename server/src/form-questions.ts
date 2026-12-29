import type { FormQuestion, FormTools, Unchecked } from '@vocator/plugin-kit/server';

import type { FieldType, FieldValue } from './field-types.ts';
import { readValue } from './field-values.ts';
import { formLeaves, type FormBlock, type PluginQuestion } from './form-content.ts';
import type { FormProblem } from './form-problems.ts';
import { reasonOf } from './plugin-blocks.ts';
import { sure } from './sure.ts';

interface Known extends FormQuestion<Unchecked> {
  base: FieldType;
}

/** The questions that plugins add to forms. */
export interface PluginQuestions {
  add(plugin: string, key: string, question: Known): void;
  /** What holds the answer, or nothing when the plugin is not there. */
  baseOf(block: PluginQuestion): FieldType | undefined;
  findProblems(blocks: FormBlock[]): FormProblem[];
  /** The question for visitors. Throws when the plugin makes a mistake. */
  draw(block: PluginQuestion, tools: FormTools): string;
  /** The answer in what someone sent. Throws when it is not right. */
  read(block: PluginQuestion, sent: string[]): FieldValue | null;
}

export function createPluginQuestions(): PluginQuestions {
  const known = new Map<string, Known>();
  const find = ({ plugin, question }: PluginQuestion) => known.get(`${plugin}/${question}`);
  function problemsOf(block: PluginQuestion): FormProblem[] {
    const { id: at, pluginName, plugin } = block;
    const question = find(block);
    if (!question) {
      return [{ at, problem: 'plugin', detail: pluginName || plugin }];
    }
    try {
      const problems = question.findProblems?.(question.settings.parse(block.settings)) ?? [];
      return problems.map(({ text, texts }) => ({
        ...{ at, problem: 'own' as const, detail: text },
        ...(texts && { details: texts }),
      }));
    } catch (error) {
      return [{ at, problem: 'broken', detail: reasonOf(error) }];
    }
  }
  return {
    draw(block, tools) {
      const question = sure(find(block));
      return question.draw(question.settings.parse(block.settings), tools);
    },
    read(block, sent) {
      const { base: type, settings, read } = sure(find(block));
      const given = read ? read(sent, settings.parse(block.settings)) : (sent[0] ?? null);
      // The options are up to the plugin, so any text is one.
      if (type !== 'choice' && type !== 'choices') {
        return readValue({ type }, given);
      }
      const values = [given ?? []].flat().map(String).filter(Boolean);
      if (type === 'choice') {
        return readValue({ type: 'text' }, values[0] ?? null);
      }
      return values.length ? values.slice(0, 500) : null;
    },
    add: (plugin, key, question) => void known.set(`${plugin}/${key}`, question),
    baseOf: (block) => find(block)?.base,
    findProblems: (blocks) =>
      formLeaves(blocks).flatMap((block) => (block.type === 'plugin' ? problemsOf(block) : [])),
  };
}
