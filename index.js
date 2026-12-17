const express = require('express');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');

const PORT = process.env.PORT || 3030;
const API_KEY = process.env.BOT_API_KEY || 'camillo2026';

const app = express();
app.use(express.json());

let sock = null;
let isConnected = false;

async function startWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\n=================================================');
      console.log('ESCANEIE O QR CODE ABAIXO COM O WHATSAPP SECUNDARIO:');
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
    const jid = `${rawPhone}@s.whatsapp.net`;
    await sock.sendMessage(jid, { text });
    return res.json({ ok: true, message: 'Mensagem enviada via servidor proprio!' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}

app.get('/send', handleSend);
app.post('/send', handleSend);

app.listen(PORT, () => {
  console.log(`🚀 Servidor WhatsApp Camillo rodando em http://localhost:${PORT}`);
  startWhatsApp();
});
