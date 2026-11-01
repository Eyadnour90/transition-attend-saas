export class TourError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export async function tourResult(result: {data: unknown; error: unknown}): Promise<{token?: string; remainingSeconds?: number}> {
  const data = result.data as {token?: string; remainingSeconds?: number; error?: string} | null;
  if (!result.error && data && !data.error) return data;
  let code = data?.error;
  const context = (result.error as {context?: Response} | null)?.context;
  if (!code && context instanceof Response) {
    try { code = (await context.clone().json()).error; } catch { /* transport error */ }
  }
  throw new TourError(code || 'TOUR_UNAVAILABLE');
}

export function tourErrorText(error: unknown, ar: boolean): string {
  const code = error instanceof TourError ? error.code : 'TOUR_UNAVAILABLE';
  if (code === 'TOUR_ALREADY_USED') return ar
    ? 'سبق استخدام الجولة من هذه الشبكة. يمكنك اختيار باقة لبدء تجربتك.'
    : 'A tour has already been used on this network. Choose a plan to start your trial.';
  if (code === 'TOUR_EXPIRED') return ar
    ? 'انتهت مدة الجولة التعريفية. يمكنك اختيار باقة لبدء تجربتك.'
    : 'Your tour has ended. Choose a plan to start your trial.';
  return ar
    ? 'تعذر فتح الجولة مؤقتًا. حاول مرة أخرى بعد قليل.'
    : 'Unable to open the tour right now. Please retry shortly.';
}
