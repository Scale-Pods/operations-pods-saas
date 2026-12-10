// Vercel serverless entry point for every /api request (see vercel.json).
import { handleApi } from '../server/apiHandler.mjs';

export default handleApi;
