import { handleApi } from '../serverless/handler.js';

export default {
  fetch: (request: Request) => handleApi(request),
};
