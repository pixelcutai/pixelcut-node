export interface PixelcutErrorDetails {
  status?: number;
  jobId?: string;
  cause?: unknown;
}

/** Thrown for every failed request. Check `code` to handle a specific failure. */
export class PixelcutError extends Error {
  /** The API's `error_code`, or one of `missing_api_key`, `rate_limited`, `timeout`, `connection_error`, `job_failed`, `unexpected_response`. */
  readonly code: string;
  /** HTTP status, when the API responded. */
  readonly status?: number;
  /** Video job ID, when a job had already started. Pass it to `waitForVideo` to pick the job up again. */
  readonly jobId?: string;

  constructor(message: string, code: string, details: PixelcutErrorDetails = {}) {
    super(message, { cause: details.cause });
    this.name = 'PixelcutError';
    this.code = code;
    this.status = details.status;
    this.jobId = details.jobId;
  }
}
