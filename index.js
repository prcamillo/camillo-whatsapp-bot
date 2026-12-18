const express = require('express');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
} = require('@whiskeysockets/baileys');

const PORT = process.env.PORT || 3030;
const API_KEY = process.env.BOT_API_KEY || 'camillo2026';

const app = express();
app.use(express.json());

let sock = null;
let isConnected = false;
let latestQr = null;

async function startWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome'),
    syncFullHistory: false,
    markOnlineOnConnect: false,
    printQRInTerminal: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      latestQr = qr;
      console.log('\n=================================================');
      console.log('ESCANEIE O QR CODE ACESSANDO /qr NO NAVEGADOR:');
      console.log('=================================================\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'close') {
      isConnected = false;
      const shouldReconnect =
        lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      console.log('[WhatsApp] Conexao fechada. Reconectando:', shouldReconnect);
      if (shouldReconnect) {
        setTimeout(startWhatsApp, 3000);
      }
    } else if (connection === 'open') {
      isConnected = true;
      console.log('\n✅ [WhatsApp] Conectado com sucesso! Pronto para enviar pedidos.\n');
    }
  });
}

app.get('/status', (req, res) => {
  res.json({ ok: true, connected: isConnected });
});

app.get('/qr', (req, res) => {
  if (isConnected) {
    return res.send('<html><body style="font-family:sans-serif;text-align:center;padding:40px;"><h2>✅ WhatsApp ja conectado com sucesso!</h2></body></html>');
  }
  if (!latestQr) {
    return res.send('<html><head><meta http-equiv="refresh" content="3"></head><body style="font-family:sans-serif;text-align:center;padding:40px;"><h2>⏳ Gerando QR Code... aguarde 3 segundos.</h2></body></html>');
  }
  const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=340x340&data=${encodeURIComponent(latestQr)}`;
  res.send(`<html><head><meta http-equiv="refresh" content="20"></head><body style="font-family:sans-serif;text-align:center;padding:30px;background:#f8fafc;"><h2>📱 Escaneie com o WhatsApp (47) 99254-9997</h2><p>Aparelhos conectados → Conectar aparelho</p><img src="${qrImg}" style="border:12px solid #fff;border-radius:16px;box-shadow:0 4px 20px rgba(0,0,0,0.1);"/></body></html>`);
});

async function handleSend(req, res) {
  const key = req.query.apikey || req.body?.apikey;
  if (key !== API_KEY) {
    return res.status(401).json({ ok: false, error: 'APIKey invalida' });
  }

  const rawPhone = String(req.query.phone || req.body?.phone || '').replace(/\D/g, '');
  const text = String(req.query.text || req.body?.text || '').trim();

  if (!rawPhone || !text) {
    return res.status(400).json({ ok: false, error: 'Informe phone e text' });
  }

  if (!isConnected || !sock) {
    return res.status(503).json({ ok: false, error: 'WhatsApp ainda nao conectado via QR Code' });
  }

  try {
    let targetJid = `${rawPhone}@s.whatsapp.net`;
    try {
      const [result] = await sock.onWhatsApp(rawPhone);
      if (result?.exists && result?.jid) {
        targetJid = result.jid;
      }
    } catch (lookupErr) {
      console.warn('[WhatsApp] onWhatsApp lookup fallback:', lookupErr.message);
    }
    await sock.sendMessage(targetJid, { text });
    return res.json({ ok: true, message: 'Mensagem enviada via servidor proprio!', jid: targetJid });
  } catch (err) {
    console.error('[WhatsApp] Erro completo no sendMessage:', err);
    return res.status(500).json({
      ok: false,
      error: err.message,
      output: err.output || null,
      data: err.data || null,
      stack: err.stack ? err.stack.split('\n').slice(0, 4) : null,
    });
  }
}

app.get('/send', handleSend);
app.post('/send', handleSend);

app.listen(PORT, () => {
  console.log(`🚀 Servidor WhatsApp Camillo rodando em http://localhost:${PORT}`);
  startWhatsApp();
});
