import { createServer } from 'node:http';

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

/** A stand-in for the API that records requests and plays back responses. */
export async function startServer(t, respond) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const type = req.headers['content-type'] ?? '';
    const raw = Buffer.concat(chunks);
    const request = { method: req.method, path: req.url, headers: req.headers };
    if (type.startsWith('application/json')) request.json = JSON.parse(raw.toString());
    if (type.startsWith('multipart/form-data')) {
      request.form = await new Response(raw, { headers: { 'content-type': type } }).formData();
    }
    requests.push(request);

    if (req.url.startsWith('/files/')) return res.end(JPEG);
    const { status = 200, body = { result_url: `${baseUrl}/files/result.jpg` }, headers = {} } =
      respond?.(request, requests.length) ?? {};
    res.writeHead(status, headers);
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { baseUrl, requests };
}
