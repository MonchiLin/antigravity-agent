import { createContext, useContext } from "react";

const DOTS = "•••";

/** Keeps the first letter, which is enough to tell accounts apart. */
const hideEmail = (email: string) => `${email.slice(0, 1)}${DOTS}@${DOTS}`;

/** Hides addresses and the user's name in paths, wherever they are in the text. */
export function hide(text: string): string {
  return text
    .replace(/[^\s@"'<>(),;:/\\]+@[^\s@"'<>(),;:/\\]+/g, hideEmail)
    .replace(/((?:^|[\\/])(?:users|home)[\\/]+)[^\\/]+/gi, `$1${DOTS}`);
}

export const Privacy = createContext(false);

/** Shows text as it is, or without private details while those are hidden. */
export function usePrivate(): (text: string) => string {
  return useContext(Privacy) ? hide : (text) => text;
}
