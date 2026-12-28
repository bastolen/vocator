const en = {
  image: 'Image',
  choose: 'Choose a picture',
  add: 'Add a picture',
  uploading: 'Uploading the picture',
  uploadingAll: (count: string, isOne: boolean) =>
    isOne ? 'Uploading the picture' : `Uploading ${count} pictures`,
  uploaded: (name: string) => `${name} is added`,
  notAdded: (name: string) => `${name} is not added`,
  severalNotAdded: (count: string) => `${count} files are not added`,
  mayNotAdd: 'You cannot add pictures. Ask an administrator for access.',
  stopped: 'Not all pictures are added',
  stoppedText: 'You left the editor before they were uploaded. Add them again.',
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

  // Cover
  background: 'Background picture',
  overlayColor: 'Overlay color',
  overlayHint: 'Outlook on Windows, and people who do not load pictures, see only this color.',
  hardToRead: (contrast: string) =>
    `The text is hard to read on this color. The contrast is ${contrast} to 1, and 4.5 to 1 is the least.`,
  overlay: 'Overlay opacity',
  overlayText: 'The higher it is, the easier it is to read the text on the picture.',
  badOverlay: 'Choose a number from 0 to 100.',
  buttonLink: 'Button link',
  parts: { heading: 'Heading', text: 'Text', button: 'Button' },
  writeHere: { heading: 'Write a heading', text: 'Write your text', button: 'Button' },

  // Video
  videoLink: 'Video URL',
  videoLinkHint: 'The page where someone can watch it, such as https://example.com/video',
  thumbnail: 'Thumbnail',
  videoText:
    'An email cannot play a video. People see the thumbnail with a play button, and it opens the video.',
  inPage: {
    videoText:
      'The video does not play on this page. People see the thumbnail with a play button, and it opens the video.',
  },
  watch: 'Watch the video',
  watchThis: (title: string) => `Watch the video: ${title}`,
}

const nl: typeof en = {
  image: 'Afbeelding',
  choose: 'Afbeelding kiezen',
  add: 'Afbeelding toevoegen',
  uploading: 'Afbeelding uploaden',
  uploadingAll: (count, isOne) =>
    isOne ? 'Afbeelding uploaden' : `${count} afbeeldingen uploaden`,
  uploaded: (name) => `${name} is toegevoegd`,
  notAdded: (name) => `${name} is niet toegevoegd`,
  severalNotAdded: (count) => `${count} bestanden zijn niet toegevoegd`,
  mayNotAdd: 'Je kunt geen afbeeldingen toevoegen. Vraag een beheerder om toegang.',
  stopped: 'Niet alle afbeeldingen zijn toegevoegd',
  stoppedText: 'Je verliet de editor voordat ze geüpload waren. Voeg ze opnieuw toe.',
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

  background: 'Achtergrondafbeelding',
  overlayColor: 'Overlaykleur',
  overlayHint: 'Outlook op Windows en mensen die geen afbeeldingen laden, zien alleen deze kleur.',
  hardToRead: (contrast) =>
    `De tekst is slecht te lezen op deze kleur. Het contrast is ${contrast} op 1, en minstens 4,5 op 1 is nodig.`,
  overlay: 'Dekking van de overlay',
  overlayText: 'Hoe hoger, hoe beter de tekst op de afbeelding te lezen is.',
  badOverlay: 'Kies een getal van 0 tot en met 100.',
  buttonLink: 'Link van de knop',
  parts: { heading: 'Kop', text: 'Tekst', button: 'Knop' },
  writeHere: { heading: 'Schrijf een kop', text: 'Schrijf je tekst', button: 'Knop' },

  videoLink: 'URL van de video',
  videoLinkHint: 'De pagina waar iemand de video kan bekijken, zoals https://example.com/video',
  thumbnail: 'Thumbnail',
  videoText:
    'Een e-mail kan geen video afspelen. Mensen zien de thumbnail met een afspeelknop, en die opent de video.',
  inPage: {
    videoText:
      'De video speelt niet op deze pagina. Mensen zien de thumbnail met een afspeelknop, en die opent de video.',
  },
  watch: 'Bekijk de video',
  watchThis: (title) => `Bekijk de video: ${title}`,
}

export const mediaWords = { en, nl }
