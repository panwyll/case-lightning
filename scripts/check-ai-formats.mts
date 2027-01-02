/**
 * Every structured AI call the engine makes, asked for once for real: the provider refuses an answer format that is too
 * large, and the callers fall back quietly when it does. Run after changing any of these formats: npm run check:ai
 * (needs ANTHROPIC_API_KEY; each call is a few hundred tokens).
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { config } from '../lib/server/config';
import { supportsAdaptiveThinking } from '../lib/server/engine/llm';
import * as extraction from '../lib/server/engine/extraction';
import { AI_FORMATS } from '../lib/server/engine/ai';
import { PaperSchema } from '../lib/server/engine/paper-reading';
import { AnswerSchema, RerankSchema } from '../lib/server/engine/file-ask';
import { RephraseSchema } from '../lib/server/comms/client-comms';

const critical = new Set(['TitleExtractionSchema', 'ContractExtractionSchema', 'LeaseExtractionSchema', 'ReportSchema', 'TitlePlanSchema']);
const all: Array<[string, unknown]> = [...Object.entries(extraction).filter(([k]) => /Schema$/.test(k)), ...Object.entries(AI_FORMATS), ['PaperSchema', PaperSchema], ['AnswerSchema', AnswerSchema], ['RerankSchema', RerankSchema], ['RephraseSchema', RephraseSchema]];
const client = new Anthropic({ apiKey: config.anthropicApiKey, maxRetries: 2, timeout: 120_000 });
let bad = 0;
const check = async ([name, schema]: [string, unknown]) => {
  const model = name === 'ClassificationSchema' ? config.engineClassifyModel : critical.has(name) ? config.engineCriticalModel : config.engineDraftModel;
  const format = zodOutputFormat(schema as never), t = Date.now();
  try {
    await client.messages.create({ model, max_tokens: 60, messages: [{ role: 'user', content: 'There is nothing to read. Return the emptiest valid answer.' }], output_config: supportsAdaptiveThinking(model) ? { effort: 'low', format } : { format } } as never);
    console.log(`ok   ${name} (${model}, ${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) { bad++; console.log(`FAIL ${name} (${model}): ${(e as Error).message.slice(0, 220)}`); }
};
const queue = [...all];
await Promise.all(Array.from({ length: 6 }, async () => { for (let x = queue.shift(); x; x = queue.shift()) await check(x); }));
console.log(bad ? `${bad} of ${all.length} refused` : `all ${all.length} accepted`);
process.exit(bad ? 1 : 0);
