/**
 * Jump to's keyword index (#358): everyday words a person types ("photo",
 * "celsius", "wifi", "kid") and the one page or setting each lands on.
 * Each place's name, where it is and its words are in i18n/<lang>/admin/jump.json
 * (`admin.jump.<id>.label`, `.where`, `.words`, comma-separated), so German
 * finds "Mülltag". A word is matched whole or as its start, never fuzzily.
 */

export interface JumpPlace {
  id: string;
  /** Where it goes: a section, a tab, and maybe a section of the page to scroll to. */
  hash: string;
}

export const JUMP_PLACES: JumpPlace[] = [
  { id: 'photos', hash: '#/design/pictures' },
  { id: 'screensavers', hash: '#/design/screensavers' },
  { id: 'cameras', hash: '#/features/cameras' },
  { id: 'units', hash: '#/settings/language' },
  { id: 'language', hash: '#/settings/language' },
  { id: 'clock', hash: '#/settings/language/clock' },
  { id: 'guestWifi', hash: '#/automations/moments/guest-wifi' },
  { id: 'doorbell', hash: '#/automations/moments' },
  { id: 'network', hash: '#/settings/network' },
  { id: 'night', hash: '#/design/night' },
  { id: 'password', hash: '#/account' },
  { id: 'accounts', hash: '#/people/accounts' },
  { id: 'kids', hash: '#/people/permissions' },
  { id: 'textSize', hash: '#/design/look/house-text-size' },
  { id: 'lightGroups', hash: '#/rooms' },
  { id: 'addScreen', hash: '#/screens/add' },
  { id: 'trash', hash: '#/household/trash' },
  { id: 'sources', hash: '#/settings/sources' },
  { id: 'homeAssistant', hash: '#/settings/connection-ha' },
  { id: 'messages', hash: '#/household' },
  { id: 'themes', hash: '#/design/themes' },
  { id: 'updates', hash: '#/settings/system' },
];
