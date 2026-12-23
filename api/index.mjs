// Vercel serverless entry: all /api/* requests land here (see vercel.json).
// FAL_KEY must be set in Vercel project env vars (server-side only).
import app from '../server/index.mjs';
export default app;
