import { handleApi } from '../serverless/handler';

export default {
  fetch: (request: Request) => {
    const routedUrl = new URL(request.url);
    const apiPath = routedUrl.searchParams.get('__trustflow_path');

    if (!apiPath) return handleApi(request);

    routedUrl.pathname = `/api/${apiPath.replace(/^\/+/, '')}`;
    routedUrl.searchParams.delete('__trustflow_path');

    return handleApi(new Request(routedUrl, request));
  },
};
