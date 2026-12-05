import { defineTool } from '@flue/runtime';
import { MoveSchema, ReflectionSchema } from './protocol.ts';
import type { Json } from './protocol.ts';
import { EmptyInputSchema, StateInputSchema } from './player-service.ts';
import type { PlayerCommand } from './player-service.ts';

/** Native Flue tool definitions and CLI invoke exactly the same scoped commands. */
export function playerTools(execute: (command: PlayerCommand) => Promise<Json>) {
  return [
    defineTool({
      name: 'getGameState', description: 'Read your active decision context, objective, observed evidence and scoped city state. Humans must omit city; infected may select only availableCities.',
      input: StateInputSchema,
      run: async ({ data }) => ({ output: await execute({ name: 'getGameState', arguments: data }) }),
    }),
    defineTool({
      name: 'getOptions', description: 'Read the numbered options for the active action, allocation or travel decision. Required before makeMove.',
      input: EmptyInputSchema,
      run: async ({ data }) => ({ output: await execute({ name: 'getOptions', arguments: data }) }),
    }),
    defineTool({
      name: 'makeMove', description: 'Commit one choice index from getOptions with an optional teammate message. Requires getGameState and getOptions first. Ends this decision.',
      input: MoveSchema,
      run: async ({ data }) => ({ output: await execute({ name: 'makeMove', arguments: data }), terminate: true }),
    }),
    defineTool({
      name: 'getScratchpad', description: 'Read only your notes and observed event evidence. Required before updateScratchpad.',
      input: EmptyInputSchema,
      run: async ({ data }) => ({ output: await execute({ name: 'getScratchpad', arguments: data }) }),
    }),
    defineTool({
      name: 'updateScratchpad', description: 'During reflection only, submit up to eight notes citing your observed event IDs. Human total text budget 1500 characters; agent budget 6000. Ends this decision.',
      input: ReflectionSchema,
      run: async ({ data }) => ({ output: await execute({ name: 'updateScratchpad', arguments: data }), terminate: true }),
    }),
  ] as const;
}
