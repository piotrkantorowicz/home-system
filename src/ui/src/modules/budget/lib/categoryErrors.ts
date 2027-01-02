import { errorProblem } from '../api/client';

const ERRORS: Record<string, string> = {
  'budget.duplicate_category_name': 'category_name_taken',
  'budget.too_many_categories': 'category_too_many',
};

/** The text for a refusal that has one of its own; `undefined` for any other. */
export function categoryErrorKey(error: unknown): string | undefined {
  const problem = errorProblem(error);
  return typeof problem === 'object' &&
    problem !== null &&
    'code' in problem &&
    typeof problem.code === 'string'
    ? ERRORS[problem.code]
    : undefined;
}
