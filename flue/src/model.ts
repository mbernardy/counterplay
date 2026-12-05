export const defaultModel = 'vercel-ai-gateway/anthropic/claude-opus-5.5';

export function modelSpecifier(value: string): string {
  if (!value.startsWith('vercel-ai-gateway/') || value.length > 200 || /\s/.test(value)) {
    throw new Error('FLUE_MODEL must be a vercel-ai-gateway/<vendor>/<model> specifier');
  }
  return value;
}
