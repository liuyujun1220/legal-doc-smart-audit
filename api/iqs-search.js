/**
 * Vercel Serverless：代理联网检索到阿里云 IQS，避免浏览器 CORS。
 * 部署后前端请求 /api/iqs-search 会由该函数转发到 cloud-iqs.aliyuncs.com
 */
const IQS_URL = 'https://cloud-iqs.aliyuncs.com/search/llm';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const key = (req.headers['x-api-key'] || '').trim()
    || (req.headers.authorization || '').replace(/^(bearer|earer)\s+/i, '').trim();
  if (!key) {
    return res.status(401).json({ message: 'Missing X-API-Key or Authorization' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  } catch {
    body = '{}';
  }

  try {
    const response = await fetch(IQS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': key,
        'Authorization': `Bearer ${key}`,
      },
      body,
    });
    const text = await response.text();
    res.status(response.status).setHeader('Content-Type', 'application/json').end(text);
  } catch (e) {
    res.status(502).json({ message: '代理请求失败: ' + (e.message || String(e)) });
  }
}
