import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
} from 'openai';
import { describeHttpFailure } from './errors-http';

function detail(error: APIError): string {
  return (error.message ?? '').slice(0, 240);
}

/**
 * Turns SDK / network failures into something a person can act on.
 * The raw provider payload is kept, but only as a short tail.
 */
export function describeAIError(error: unknown): string {
  if (error instanceof APIUserAbortError) return '请求已取消';
  if (error instanceof APIConnectionTimeoutError) return '连接模型接口超时：请检查网络或代理。';
  if (error instanceof APIConnectionError) return '无法连接模型接口：请检查 Base URL、网络或代理。';
  if (error instanceof APIError) return describeHttpFailure(error.status, detail(error));
  if (error instanceof Error) return error.message;
  return String(error);
}