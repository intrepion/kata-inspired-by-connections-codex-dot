import { copyFile } from 'node:fs/promises';
// Puzzle data stays in its original JS files. Copy only the generated app modules.
for (const f of ['app.js','game.js','puzzles.js'])
  await copyFile(new URL('../.compiled/'+f, import.meta.url), new URL('../'+f, import.meta.url));
