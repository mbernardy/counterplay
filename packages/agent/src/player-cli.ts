import { Effect } from 'effect';
import * as v from 'valibot';
import { pathToFileURL } from 'node:url';
import { activeIdentity, playerLayer } from './player-runtime.ts';
import { CommandSchema, PlayerService } from './player-service.ts';

/** No path or player selectors are accepted; JSON arguments use the native tool schemas. */
export function parseCli(argv: string[]) {
  const [verb, json = '{}', ...extra] = argv;
  if (extra.length) throw new Error('Use one JSON argument; paths and identity overrides are not accepted');
  const names = new Map([
    ['state', 'getGameState'], ['options', 'getOptions'], ['act', 'makeMove'],
    ['scratchpad', 'getScratchpad'], ['reflect', 'updateScratchpad'],
  ]);
  const name = names.get(verb);
  if (!name) throw new Error('Usage: player-cli.ts state|options|act|scratchpad|reflect [JSON]');
  return v.parse(CommandSchema, { name, arguments: JSON.parse(json) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const command = parseCli(process.argv.slice(2));
    const output = await Effect.runPromise(Effect.gen(function* () {
      const identity = yield* activeIdentity;
      const service = yield* PlayerService;
      return yield* service.execute({ identity, command });
    }).pipe(Effect.provide(playerLayer())));
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch {
    process.stderr.write('Player command failed: invalid input, inactive decision or unavailable private store.\n');
    process.exitCode = 1;
  }
}
