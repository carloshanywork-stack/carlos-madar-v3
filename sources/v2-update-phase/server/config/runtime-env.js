import { getUpdateContext } from '../update-runtime/context.mjs';
export const env = getUpdateContext()?.env ?? (await import('./env.js')).env;
