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
export declare class StytchError extends Error {
    status_code: number;
    request_id: string;
    error_type: string;
    error_message: string;
    error_url: string;
    error_details: Map<string, any> | undefined;
    constructor(data: StytchErrorJSON | OAuth2ErrorJSON);
}
export declare class RequestError extends Error {
    request: requestConfig;
    /** Set only when a response arrived but could not be read or parsed as JSON. */
    status_code?: number;
    /** Set only when a response arrived but could not be parsed as JSON. */
    response_body?: string;
    constructor(message: string, request: requestConfig, response?: {
        status_code: number;
        body?: string;
    });
}
export declare class ClientError extends Error {
    code: string;
    cause: unknown;
    constructor(code: string, message: string, cause?: unknown);
}
