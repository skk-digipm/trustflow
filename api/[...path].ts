import { handleApi } from '../serverless/handler';

export default {
  fetch: (request: Request) => handleApi(request),
};

