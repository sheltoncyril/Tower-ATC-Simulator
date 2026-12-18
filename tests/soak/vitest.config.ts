import { defineConfig } from 'vitest/config';

// `npm run soak`: the bot plays many shifts of every level (see docs/BOT.md). Not part of `npm test`.
export default defineConfig({ test: { include: ['tests/soak/**/*.soak.ts'], testTimeout: 7_200_000, reporters: ['verbose'] } });
