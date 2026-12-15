// Writes the fixtures to tests/conformance/fixtures-out/<problem>/ (also run by global-setup.ts before the tests):
//   cases/   one file per boundaryCase (image problems; names by the mock format, _b _c on repeats)
//   edge/    the G2 edge files: exactly 5 × 1024 × 1024 bytes and one byte more (complete image + zero padding)
//   texts.json  every text case + the G2 text edges (text problems)
// Every image is checked with the web's own G2 validator (lib/rules isCompleteImage) so a bad fixture fails here.
//   npm run fixtures            (PROBLEM=02 npm run fixtures for another adapter)

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isCompleteImage } from '../../web/lib/rules';
import { MAX_IMAGE_BYTES, edgeImage, itemsFromCases, problemUnderTest, textOfLength } from './fixtures';

export const OUT_DIR = path.join(__dirname, 'fixtures-out');

export function generateFixtures(): string {
  const problem = problemUnderTest();
  const dir = path.join(OUT_DIR, problem.id);
  rmSync(dir, { recursive: true, force: true });
  if (problem.itemKind === 'image') {
    const items = itemsFromCases(problem.boundaryCases, problem);
    const edges = [edgeImage(MAX_IMAGE_BYTES, 'max5mb', problem), edgeImage(MAX_IMAGE_BYTES + 1, 'over5mb', problem)];
    for (const [sub, list] of [['cases', items], ['edge', edges]] as const) {
      mkdirSync(path.join(dir, sub), { recursive: true });
      for (const it of list) {
        const f = it.file!;
        if (!isCompleteImage(new Uint8Array(f.buffer)))
          throw new Error(`fixture ${f.name} is not a complete image for the web's G2 check`);
        writeFileSync(path.join(dir, sub, f.name), f.buffer);
      }
    }
  } else {
    mkdirSync(dir, { recursive: true });
    const texts = {
      cases: problem.boundaryCases.map((c) => ({ rule: c.rule, text: c.input, expect: c.expect, note: c.note })),
      edge: { len500: textOfLength(500), len501: textOfLength(501), blank: '' },
    };
    writeFileSync(path.join(dir, 'texts.json'), JSON.stringify(texts, null, 2) + '\n');
  }
  return dir;
}

if (require.main === module) console.log(`fixtures → ${generateFixtures()}`);
