// Coach API: forwards chat and week-check requests to Anthropic, keeping the key server-side.
// Tries the newer model first and falls back to the older one if it isn't available on this key.
const MODELS = ['claude-sonnet-5-5', 'claude-sonnet-4-5'];

export default async function handler(req, res) {
  // Handle CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).end();

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error('ANTHROPIC_API_KEY not set');
    return res.status(500).json({ error: 'API key not configured' });
  }

  const { messages, systemPrompt } = req.body;

  try {
    let lastError = 'API error';
    for (const model of MODELS) {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({ model, max_tokens: 1024, system: systemPrompt, messages }),
      });
      const data = await response.json();
      if (response.ok) {
        const content = data.content?.[0]?.text || '';
        return res.status(200).json({ content });
      }
      lastError = data.error?.message || 'API error';
      console.error(`Anthropic error (${model}):`, data);
      // Only fall back when the model itself is the problem (not found / not permitted).
      const modelProblem = response.status === 404 || /model/i.test(lastError);
      if (!modelProblem) break;
    }
    return res.status(500).json({ error: lastError });
  } catch (err) {
    console.error('Handler error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
}
