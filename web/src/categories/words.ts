import { plural } from '@vocator/ui-kit';

const en = {
  intro:
    'Keep everything that belongs together in one place, such as what you made for an open day.',
  search: 'Search categories',
  newCategory: 'New category',
  make: 'Make category',
  made: (name: string) => `Category ${name} made`,
  none: 'No categories yet',
  noneText:
    'Put the emails, forms, landing pages, segments and campaigns that belong together in one category.',
  notFound: 'No categories found',
  notFoundText: 'Try another word.',
  found: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} category`, other: `${shown} categories` }),
  name: 'Name',
  description: 'Description',
  descriptionHint: 'What it is for, for your colleagues. You can leave this empty.',
  items: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} item`, other: `${shown} items` }),
  itemsTitle: 'Items',
  edit: 'Edit category',
  save: 'Save',
  delete: 'Delete category',
  deleteText: (count: number, shown: string) =>
    count
      ? plural('en', count, {
          one: `${shown} item loses this category. The item itself stays.`,
          other: `${shown} items lose this category. The items themselves stay.`,
        })
      : 'There is nothing in it.',
  gone: 'This category does not exist any more',
  goneText: 'Someone deleted it. What was in it is still there.',
  toCategories: 'To categories',
  searchIn: 'Search this category',
  kind: 'Kind',
  everything: 'Everything',
  addItems: 'Add items',
  addIntro: (name: string) =>
    `Choose what belongs in ${name}. An item can be in several categories.`,
  findItems: 'Search items',
  add: (count: number, shown: string) =>
    count ? plural('en', count, { one: `Add ${shown} item`, other: `Add ${shown} items` }) : 'Add',
  added: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} item added`, other: `${shown} items added` }),
  chooseFirst: 'Choose at least one item.',
  noChoices: 'Everything that you may add is already in it',
  noItems: 'No items found',
  more: (shown: string) => `And ${shown} more. Search to find them.`,
  empty: 'Nothing in this category yet',
  emptyText: 'Add emails, forms, landing pages, segments and campaigns that belong together.',
  hidden: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} item in this category is not shown, because your role may not see it.`,
      other: `${shown} items in this category are not shown, because your role may not see them.`,
    }),
  remove: 'Remove from category',
  removed: (name: string) => `${name} removed from the category`,
  state: 'Status',
  people: 'People',
  lastChanged: 'Last changed',
  categories: 'Categories',
  fieldHint: 'Choose a category or type a new name.',
  chooseHint: 'Choose one of the categories that exist.',
  cannotMake: (name: string) => `There is no category ${name}, and your role may not make one.`,
  noneChosen: 'In no category',
  filter: 'Filter by category',
  all: 'All categories',
  without: 'No category',
  changed: 'Categories saved',
  done: 'Done',
};

export type CategoryWords = typeof en;

const nl: CategoryWords = {
  intro: 'Bewaar alles wat bij elkaar hoort op één plek, zoals wat je voor een open dag maakte.',
  search: 'Categorieën zoeken',
  newCategory: 'Nieuwe categorie',
  make: 'Categorie maken',
  made: (name) => `Categorie ${name} gemaakt`,
  none: 'Nog geen categorieën',
  noneText:
    'Zet de e-mails, formulieren, landingspagina’s, segmenten en campagnes die bij elkaar horen in één categorie.',
  notFound: 'Geen categorieën gevonden',
  notFoundText: 'Probeer een ander woord.',
  found: (count, shown) =>
    plural('nl', count, { one: `${shown} categorie`, other: `${shown} categorieën` }),
  name: 'Naam',
  description: 'Omschrijving',
  descriptionHint: 'Waar deze voor is, voor je collega’s. Je mag dit leeg laten.',
  items: (count, shown) => plural('nl', count, { one: `${shown} item`, other: `${shown} items` }),
  itemsTitle: 'Items',
  edit: 'Categorie bewerken',
  save: 'Opslaan',
  delete: 'Categorie verwijderen',
  deleteText: (count, shown) =>
    count
      ? plural('nl', count, {
          one: `${shown} item raakt deze categorie kwijt. Het item zelf blijft.`,
          other: `${shown} items raken deze categorie kwijt. De items zelf blijven.`,
        })
      : 'Er zit niets in.',
  gone: 'Deze categorie bestaat niet meer',
  goneText: 'Iemand heeft de categorie verwijderd. Wat erin zat, is er nog.',
  toCategories: 'Naar categorieën',
  searchIn: 'In deze categorie zoeken',
  kind: 'Soort',
  everything: 'Alles',
  addItems: 'Items toevoegen',
  addIntro: (name) => `Kies wat in ${name} hoort. Een item kan in meerdere categorieën zitten.`,
  findItems: 'Items zoeken',
  add: (count, shown) =>
    count
      ? plural('nl', count, { one: `${shown} item toevoegen`, other: `${shown} items toevoegen` })
      : 'Toevoegen',
  added: (count, shown) =>
    plural('nl', count, { one: `${shown} item toegevoegd`, other: `${shown} items toegevoegd` }),
  chooseFirst: 'Kies minstens één item.',
  noChoices: 'Alles wat je mag toevoegen, zit er al in',
  noItems: 'Geen items gevonden',
  more: (shown) => `En nog ${shown}. Zoek om ze te vinden.`,
  empty: 'Nog niets in deze categorie',
  emptyText:
    'Voeg e-mails, formulieren, landingspagina’s, segmenten en campagnes toe die bij elkaar horen.',
  hidden: (count, shown) =>
    plural('nl', count, {
      one: `${shown} item in deze categorie zie je niet, omdat je rol dat niet mag bekijken.`,
      other: `${shown} items in deze categorie zie je niet, omdat je rol die niet mag bekijken.`,
    }),
  remove: 'Uit categorie halen',
  removed: (name) => `${name} uit de categorie gehaald`,
  state: 'Status',
  people: 'Mensen',
  lastChanged: 'Laatst gewijzigd',
  categories: 'Categorieën',
  fieldHint: 'Kies een categorie of typ een nieuwe naam.',
  chooseHint: 'Kies een van de categorieën die er zijn.',
  cannotMake: (name) => `Er is geen categorie ${name}, en je rol mag er geen maken.`,
  noneChosen: 'In geen categorie',
  filter: 'Filteren op categorie',
  all: 'Alle categorieën',
  without: 'Geen categorie',
  changed: 'Categorieën opgeslagen',
  done: 'Klaar',
};

export const categoryWords = { en, nl };
