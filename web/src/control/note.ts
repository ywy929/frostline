// A note on a change (phase 5): at most 500 characters, counted as sentrel counts them (code
// points), so the counter never lets through a note the server would refuse.
export const NOTE_MAX = 500;

export function noteLength(text: string): number {
  return [...text].length;
}

export function noteProblem(text: string): string | null {
  const over = noteLength(text) - NOTE_MAX;
  return over > 0 ? `The note is ${over} character${over === 1 ? "" : "s"} too long.` : null;
}
