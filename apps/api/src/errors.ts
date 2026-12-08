import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class AppHttpError extends Error {
  readonly code: string;
  readonly status: ContentfulStatusCode;
  readonly retryable: boolean;
  readonly headers: Record<string, string> | undefined;

  constructor(
    code: string,
    status: ContentfulStatusCode,
    message: string,
    options?: {
      retryable?: boolean | undefined;
      headers?: Record<string, string> | undefined;
    },
  ) {
    super(message);
    this.name = 'AppHttpError';
    this.code = code;
    this.status = status;
    this.retryable = options?.retryable ?? false;
    this.headers = options?.headers;
  }
}
