import { requestConfig } from "./";

export interface StytchErrorJSON {
  status_code: number;
  request_id: string;
  error_type: string;
  error_message: string;
  error_url: string;
  error_details: Map<string, any> | undefined;
}

export interface OAuth2ErrorJSON {
  status_code: number;
  request_id: string;
  error: string;
  error_description: string;
  error_uri: string;
}

export class StytchError extends Error {
  status_code: number;
  request_id: string;
  error_type: string;
  error_message: string;
  error_url: string;
  error_details: Map<string, any> | undefined;

  constructor(data: StytchErrorJSON | OAuth2ErrorJSON) {
    super(JSON.stringify(data));
    if ("error" in data) {
      this.status_code = data.status_code;
      this.request_id = data.request_id;
      this.error_type = data.error;
      this.error_message = data.error_description;
      this.error_url = data.error_uri;
    } else {
      this.status_code = data.status_code;
      this.request_id = data.request_id;
      this.error_type = data.error_type;
      this.error_message = data.error_message;
      this.error_url = data.error_url;
      this.error_details = data.error_details;
    }
  }
}

export class RequestError extends Error {
  request: requestConfig;
  /** Set only when a response arrived but could not be read or parsed as JSON. */
  status_code?: number;
  /** Set only when a response arrived but could not be parsed as JSON. */
  response_body?: string;

  constructor(
    message: string,
    request: requestConfig,
    response?: { status_code: number; body?: string }
  ) {
    super(message);
    this.request = request;
    this.status_code = response?.status_code;
    this.response_body = response?.body;
  }
}

export class ClientError extends Error {
  code: string;
  cause: unknown;

  constructor(code: string, message: string, cause?: unknown) {
    let msg = `${code}: ${message}`;
    if (cause) {
      msg += `: ${cause}`;
    }
    super(msg);
    this.code = code;
    this.cause = cause;
  }
}
