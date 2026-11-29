// POST /api/charge  { amount: 25.5 }  ->  cria a cobrança Pix na FlevoPag e devolve a resposta dela.
// Variáveis na Vercel: FLEVO_SECRET_KEY e (opcional) ALLOWED_ORIGIN, ex.: https://url345.github.io
//                      SITE_URL (opcional, para o webhook: https://seusite.vercel.app)
const BASE_URL = process.env.FLEVO_BASE_URL || 'https://pagamento-processador.org.ua';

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

  const body = req.body || {};
  const amount = Number(body.amount);
  if (!(amount >= 10 && amount <= 10000)) {
    return res.status(400).json({ error: 'Valor inválido' });
  }

  if (!process.env.FLEVO_SECRET_KEY) {
    return res.status(500).json({ error: 'FLEVO_SECRET_KEY não configurada na Vercel' });
  }

  const payload = {
    amount: Math.round(amount * 100), // FlevoPag: centavos (confirmar com um teste de R$ 1)
    description: 'Doacao Ajude o Abrigo', // sem acento, para evitar recusa do adquirente
    reference: `DOA-${Date.now()}`,
    source: 'api_externa',
  };
  if (process.env.SITE_URL) payload.postback_url = `${process.env.SITE_URL}/api/flevo-webhook`;
  // A FlevoPag exige o objeto "customer" (nome + CPF)
  const c = body.customer || {};
  const doc = String(c.document || '').replace(/\D/g, '');
  const phone = String(c.phone || '').replace(/\D/g, '');
  if (!c.name || doc.length !== 11 || phone.length < 10) {
    return res.status(400).json({ error: 'Dados do doador incompletos' });
  }
  payload.customer = {
    name: c.name,
    email: c.email || '',
    phone,
    document: doc,
  };

  try {
    const r = await fetch(`${BASE_URL}/api/v1/transaction`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': process.env.FLEVO_SECRET_KEY,
      },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const cu = payload.customer || {};
      console.error('FlevoPag respondeu', r.status, JSON.stringify(data), JSON.stringify({
        amount: payload.amount,
        nome_palavras: String(cu.name || '').trim().split(/\s+/).length,
        cpf_digitos: String(cu.document || '').length,
        cpf_final: String(cu.document || '').slice(-2),
        tel_digitos: String(cu.phone || '').length,
        email_dominio: String(cu.email || '').split('@')[1] || null,
      }));
      return res.status(502).json({ error: 'Falha ao gerar o Pix', status: r.status, detail: data });
    }
    // Devolve a resposta original + campos já separados para facilitar o site
    return res.status(200).json({
      ...data,
      pix_code: findField(data, /(copia|copy|emv|payload|qr_?code(_text)?|pix_?code)/i),
      qr_image: findField(data, /(qr.*(image|base64|url)|image)/i),
      reference: payload.reference,
    });
  } catch (e) {
    console.error('Erro ao chamar a FlevoPag', e);
    return res.status(502).json({ error: 'Falha ao chamar a FlevoPag', detail: String(e && e.message) });
  }
}
