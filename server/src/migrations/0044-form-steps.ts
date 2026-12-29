import { sql, type Kysely } from 'kysely';

/** Forms can have steps now, so every form needs the texts for those, in its own language. */
export async function formSteps(db: Kysely<unknown>) {
  const texts = {
    en: { next: 'Next', back: 'Back', step: 'Step {step} of {steps}' },
    nl: { next: 'Volgende', back: 'Vorige', step: 'Stap {step} van {steps}' },
  };
  const dutch = ['Versturen', 'Vul deze vraag in.', 'Vul een datum in.', 'Kies'];
  for (const version of ['draft', 'published']) {
    const content = sql.ref(version);
    await sql`
      update forms
      set ${content} = jsonb_set(
        ${content},
        '{texts}',
        case
          when array[
            ${content} #>> '{texts,submit}', ${content} #>> '{texts,required}',
            ${content} #>> '{texts,date}', ${content} #>> '{texts,choose}'
          ] && ${dutch}::text[]
          then ${JSON.stringify(texts.nl)}::jsonb
          else ${JSON.stringify(texts.en)}::jsonb
        end || (${content} -> 'texts')
      )
      where ${content} is not null`.execute(db);
  }
}
