import { USE_MOCK } from "../config";
import { httpApi } from "./http";
import { mockApi } from "./mock";

export { ApiError, setUnauthorizedHandler } from "./client";
export { tokenStore } from "./token";

export const api = USE_MOCK ? mockApi : httpApi;
