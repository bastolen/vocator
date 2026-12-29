import {
  ArgTypes,
  Controls,
  Description,
  Primary,
  Stories,
  Title,
  useOf,
} from '@storybook/addon-docs/blocks';

/** The page of a component: its rules, an example, its props and the other examples. */
export function DocsPage() {
  const { preparedMeta, csfFile } = useOf('meta', ['meta']);
  const playground = 'Playground' in csfFile.moduleExports;
  return (
    <>
      <Title />
      <Description of="meta" />
      <Primary />
      <div className="overflow-x-auto">
        {playground ? <Controls /> : preparedMeta.component && <ArgTypes />}
      </div>
      <Stories includePrimary={false} />
    </>
  );
}
