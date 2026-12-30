// Loaded into the command line tests in place of the network. Results echo the request that made them.
let lastBody;

globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('https://results.test/')) return new Response(lastBody);
  lastBody = init.body;
  return Response.json({ result_url: 'https://results.test/result.jpg', credits_remaining: 42 });
};
