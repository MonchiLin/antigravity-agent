const plain = (text: string) => text.toLowerCase().replace(/[\s“”"'「」:：]+/g, "");

/** The characters in this order, with others in between. */
function within(word: string, text: string) {
  let from = 0;
  for (const letter of word) {
    from = text.indexOf(letter, from) + 1;
    if (from === 0) return false;
  }
  return true;
}

/**
 * How well the text fits, or 0 when a word of it is missing. The words can be in
 * any order. Without spaces, as in Chinese, letters may be left out.
 */
export function score(wanted: string, title: string, also = ""): number {
  const shown = title.toLowerCase();
  const tight = plain(title);
  const more = `${also.toLowerCase()}\n${plain(also)}`;
  let sum = 0;
  for (const word of wanted.toLowerCase().split(/\s+/).filter(Boolean)) {
    const at = shown.indexOf(word);
    if (at >= 0) sum += /[\p{L}\p{N}]/u.test(shown[at - 1] ?? "") && /[a-z0-9]/.test(word[0]) ? 6 : 8;
    else if (tight.includes(plain(word))) sum += 6;
    else if (more.includes(word)) sum += 4;
    else if (word.length > 2 && within(plain(word), tight)) sum += 2;
    else return 0;
  }
  return sum;
}
