import { init } from '@flue/runtime';
import { GamePlayer } from './agents/game-player.ts';
import { playerApp } from './bridge.ts';
import { conversationId } from './protocol.ts';

export default playerApp({
  async run({ identity, model, task, signal }) {
    const handle = init(GamePlayer, { id: conversationId(identity.runId, identity.playerId, model) });
    try {
      const receipt = await handle.dispatch({
        initialData: { playerId: identity.playerId, model },
        message: {
          kind: 'signal', type: 'player.decision', attributes: { ...identity },
          body: `The active task is ${task}. Read your scoped tools and commit this decision using the submission tool.`,
        },
      });
      await handle.read(receipt, { signal });
    } catch (error) {
      await handle.abort();
      throw error;
    }
  },
});
