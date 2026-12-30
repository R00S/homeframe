/**
 * The admin's words, one module per language, joined from the feature files
 * when the admin is built (tools/admin-words.js adminWordsPlugin).
 */
declare module 'virtual:homeframe/admin-words/en' {
  const words: Record<string, string>;
  export default words;
}
declare module 'virtual:homeframe/admin-words' {
  /** Every language but English: its one file, fetched when the admin first speaks it. */
  const languages: Record<string, () => Promise<{ default: Record<string, string> }>>;
  export default languages;
}
