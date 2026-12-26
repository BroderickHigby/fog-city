// The addresses of this course's files (../../data/read.mjs reads them).
export const DATA = import.meta.glob('./*.{json,bin}', { eager: true, query: '?url', import: 'default' });
