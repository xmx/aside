/**
 * HTTP failure → Chinese hint, without touching the SDK.
 *
 * Kept separate from `errors.ts` so browser-side code (the settings form
 * calling `/models` directly) can describe failures without pulling the
 * whole `openai` client into the panel bundle.
 */
export function describeHttpFailure(status: number | undefined, detail = ''): string {
  const tail = detail ? `：${detail.replace(/\s+/g, ' ').trim().slice(0, 240)}` : '';

  switch (status) {
    case 400:
      if (/image|vision|multi-?modal|content[-\s]?type|unsupported/i.test(detail)) {
        return '当前模型不接受图片输入（400）：换一个支持视觉的模型，或在设置里关掉「图片输入」。';
      }
      return `请求格式有误（400）${tail}`;
    case 401:
      return '鉴权失败（401）：请检查 API Key 是否正确。';
    case 403:
      return `无权访问该模型或接口（403）${tail}`.trim();
    case 404:
      return '接口或模型不存在（404）：请检查 Base URL 与模型名。';
    case 429:
      return '请求过于频繁或额度不足（429），稍后再试。';
    default:
      return `模型接口返回 ${status ?? '异常'}${tail}`;
  }
}

/** Pulls `error.message` out of an OpenAI style error body, if there is one. */
export function errorDetail(body: string): string {
  if (!body) return '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'string') return parsed.error;
    return parsed.error?.message ?? parsed.message ?? '';
  } catch {
    return body.slice(0, 200);
  }
}