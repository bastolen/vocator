import type { FormQuestion } from '@vocator/plugin-kit/server'
import type { FieldType } from './field-types.ts'
import { formLeaves, type FormBlock, type PluginQuestion } from './form-content.ts'
import type { FormProblem } from './form-problems.ts'
import { reasonOf } from './plugin-blocks.ts'

interface Known extends FormQuestion<any> {
  base: FieldType
}

/** The questions that plugins add to forms. */
export interface PluginQuestions {
  add(plugin: string, key: string, question: Known): void
  /** What holds the answer, or nothing when the plugin is not there. */
  baseOf(block: PluginQuestion): FieldType | undefined
  findProblems(blocks: FormBlock[]): FormProblem[]
}

export function createPluginQuestions(): PluginQuestions {
  const known = new Map<string, Known>()
  const find = ({ plugin, question }: PluginQuestion) => known.get(`${plugin}/${question}`)
  function problemsOf(block: PluginQuestion): FormProblem[] {
    const { id: at, pluginName, plugin } = block
    const question = find(block)
    if (!question) return [{ at, problem: 'plugin', detail: pluginName || plugin }]
    try {
      const problems = question.findProblems?.(question.settings.parse(block.settings)) ?? []
      return problems.map(({ text, texts }) => ({
        ...{ at, problem: 'own' as const, detail: text },
        ...(texts && { details: texts }),
      }))
    } catch (error) {
      return [{ at, problem: 'broken', detail: reasonOf(error) }]
    }
  }
  return {
    add: (plugin, key, question) => void known.set(`${plugin}/${key}`, question),
    baseOf: (block) => find(block)?.base,
    findProblems: (blocks) =>
      formLeaves(blocks).flatMap((block) => (block.type === 'plugin' ? problemsOf(block) : [])),
  }
}
