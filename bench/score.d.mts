export function units(s: string, lang: string): string[];
export function edit(a: string[], b: string[]): number;
export function tally(rows: { ref: string; hyp: string; lang: string }[]): {
  err: number;
  bad: number;
  clean: number;
  n: number;
};
export function zhNum(n: number): string;
