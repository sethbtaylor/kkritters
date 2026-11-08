import type { z } from 'zod';
import { badRequest } from './errors.ts';

/** Parses a request body, turning the first validation issue into a friendly 400. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join('.');
  throw badRequest(issue?.message ?? 'Invalid request', 'invalid_request', { field });
}
