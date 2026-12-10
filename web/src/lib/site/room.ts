/**
 * A Sentence's hidden copy (its data-ghost) keeps the room the words need, but holds no text: every run of text becomes
 * an empty span whose data-room the CSS draws (Chip's rule). So the page's text holds a heading once, as search engines
 * and assistants should read it.
 */
// Any run between two tags; a run of only white space stays as it is. (Kept this simple: Bun's engine let
// />([^<]*\S[^<]*)</ run past a "<" when backtracking.)
const text = />([^<]+)</g;

export const room = (html: string): string =>
  html.replace(text, (run, words: string) => (/\S/.test(words) ? `><span data-room="${words.replace(/"/g, "&quot;")}"></span><` : run));
