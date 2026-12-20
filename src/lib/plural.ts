/** "1 note", "3 notes"; an irregular plural when given. */
export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;
