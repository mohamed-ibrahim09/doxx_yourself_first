// Build-time flag. Vite statically replaces import.meta.env.VITE_MOCK, so in a
// production build MOCK is the literal `false` and every `if (MOCK)` branch
// (and the dynamic import of ./mock) is removed by the bundler.
export const MOCK: boolean = import.meta.env.VITE_MOCK === '1';
