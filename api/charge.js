// POST /api/charge  { amount: 25.5, description?: "texto" }
// Cria a cobrança Pix na Nova Pay e devolve a resposta dela.
//
// Variáveis na Vercel (Settings > Environment Variables):
//   NOVAPAY_CI       -> client id
//   NOVAPAY_CS       -> client secret
//   ALLOWED_ORIGIN   -> (opcional) ex.: https://meusite.vercel.app  (vazio = qualquer site)
//   NOVAPAY_URL      -> (opcional) padrão: https://api.anovapay.com.br/charges

const API_URL = process.env.NOVAPAY_URL || 'https://api.anovapay.com.br/charges';

// Procura recursivamente o primeiro texto cujo nome de campo bata com o padrão
function findField(obj, regex) {
  if (!obj || typeof obj !== 'object') return null;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && regex.test(k)) return v;
    if (v && typeof v === 'object') {
      const found = findField(v, regex);
      if (found) return found;
    }
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  if (!process.env.NOVAPAY_CI || !process.env.NOVAPAY_CS) {
    return res.status(500).json({ error: 'NOVAPAY_CI e NOVAPAY_CS não configuradas na Vercel' });
  }

  const body = req.body || {};
  const amount = Number(body.amount);
  if (!(amount >= 5 && amount <= 10000)) {
    return res.status(400).json({ error: 'Valor mínimo é R$ 5,00' });
  }

  // A Nova Pay recebe o valor em REAIS (não em centavos)
  const payload = {
    amount: Math.round(amount * 100) / 100,
    description: String(body.description || 'Pagamento').slice(0, 100),
  };

  try {
    const r = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ci: process.env.NOVAPAY_CI,
        cs: process.env.NOVAPAY_CS,
      },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));

    if (!r.ok) {
      console.error('Nova Pay respondeu', r.status, JSON.stringify(data));
      return res.status(502).json({ error: 'Falha ao gerar o Pix', status: r.status, detail: data });
    }

    // Devolve a resposta original + campos já separados para facilitar o site
    return res.status(200).json({
      ...data,
      pix_code: findField(data, /(copia|copy|emv|payload|qr_?code(_text)?|pix_?code)/i),
      qr_image: findField(data, /(qr.*(image|base64|url)|image)/i),
    });
  } catch (e) {
    console.error('Erro ao chamar a Nova Pay', e);
    return res.status(502).json({ error: 'Falha ao chamar a Nova Pay', detail: String(e && e.message) });
  }
}
