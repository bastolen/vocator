const en = {
  image: 'Image',
  choose: 'Choose a picture',
  add: 'Add a picture',
  linkHint: 'Opens when someone clicks the picture. It can stay empty.',

  // Gallery
  perRow: 'Pictures per row',
  perRowHint: 'A phone shows as many next to each other, only smaller.',
  pictureAt: (place: string, count: string, alt?: string) =>
    `Picture ${place} of ${count}${alt ? `: ${alt}` : ''}`,
  earlier: 'Move earlier',
  later: 'Move later',
  moved: (place: string, count: string) => `Now picture ${place} of ${count}`,
  removed: 'The picture is out of the gallery',
  order:
    'Change the order with these arrows, by dragging with a mouse, or with Alt and an arrow key.',
  tooMany: 'A gallery has at most 50 pictures.',
}

const nl: typeof en = {
  image: 'Afbeelding',
  choose: 'Afbeelding kiezen',
  add: 'Afbeelding toevoegen',
  linkHint: 'Opent als iemand op de afbeelding klikt. Dit mag leeg blijven.',

  perRow: 'Afbeeldingen per rij',
  perRowHint: 'Een telefoon toont er evenveel naast elkaar, alleen kleiner.',
  pictureAt: (place, count, alt) => `Afbeelding ${place} van ${count}${alt ? `: ${alt}` : ''}`,
  earlier: 'Naar voren',
  later: 'Naar achteren',
  moved: (place, count) => `Nu afbeelding ${place} van ${count}`,
  removed: 'De afbeelding is uit de galerij',
  order:
    'Wijzig de volgorde met deze pijlen, door te slepen met een muis, of met Alt en een pijltjestoets.',
  tooMany: 'Een galerij heeft hoogstens 50 afbeeldingen.',
}

export const mediaWords = { en, nl }
