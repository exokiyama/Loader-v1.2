import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import {
  MEDIA_HKDF_KEY_MAPPING,
  MEDIA_PATH_MAP,
  generateWAMessageContent,
  getMediaKeys,
  hkdfInfoKey,
  proto
} from '@whiskeysockets/baileys';

async function createTempJpeg(): Promise<string> {
  const filePath = path.join(os.tmpdir(), `haxtanx-chat-theme-test-${crypto.randomUUID()}.jpg`);
  await sharp({
    create: {
      width: 64,
      height: 112,
      channels: 3,
      background: { r: 24, g: 48, b: 120 }
    }
  })
    .jpeg({ quality: 86 })
    .toFile(filePath);
  return filePath;
}

test('Baileys 7.3.1 patch registers chat-wallpaper-image defaults and HKDF info', () => {
  assert.equal(MEDIA_PATH_MAP['chat-wallpaper-image'], '/mms/chat-wallpaper-image');
  assert.equal(MEDIA_HKDF_KEY_MAPPING['chat-wallpaper-image'], 'Chat Wallpaper');
  assert.equal(hkdfInfoKey('chat-wallpaper-image'), 'WhatsApp Chat Wallpaper Keys');
});

test('generateWAMessageContent encodes custom Royal-Blue group chatTheme and decrypts uploaded wallpaper', async () => {
  const jpegPath = await createTempJpeg();
  const originalBytes = fs.readFileSync(jpegPath);
  let capturedEncPath = '';
  let capturedEncBytes = Buffer.alloc(0);
  let capturedUploadMeta: any = null;

  try {
    const message = await generateWAMessageContent(
      {
        chatTheme: {
          colorScheme: 'Royal-Blue',
          wallpaper: {
            type: 'custom',
            image: { url: jpegPath },
            dim: 0.18
          }
        }
      } as any,
      {
        jid: '120363000000000001@g.us',
        upload: async (filePath: string, opts: any) => {
          capturedEncPath = filePath;
          capturedEncBytes = fs.readFileSync(filePath);
          capturedUploadMeta = opts;
          return {
            mediaUrl: 'https://mmg.whatsapp.net/v/t62.12345-24/ignored',
            directPath: '/v/t62.12345-24/test-wallpaper.enc?ccb=11-4&oh=test'
          };
        }
      } as any
    );

    assert.equal(capturedUploadMeta?.mediaType, 'chat-wallpaper-image');
    const actualEncSha256 = crypto.createHash('sha256').update(capturedEncBytes).digest();
    assert.equal(capturedUploadMeta?.fileEncSha256B64, actualEncSha256.toString('base64'));
    assert.equal(fs.existsSync(capturedEncPath), false, 'temporary encrypted wallpaper file must be deleted after upload');

    const protocolMessage = message.protocolMessage;
    assert.ok(protocolMessage, 'expected protocolMessage');
    assert.equal(protocolMessage.type, proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING);
    assert.equal(protocolMessage.type, 34);

    const setting = protocolMessage.chatThemeSetting;
    assert.ok(setting, 'expected chatThemeSetting');
    assert.equal(setting.colorSchemeId, 'Royal-Blue');
    assert.ok(Number(setting.settingTimestampMs) > 0);
    assert.ok(setting.customImage, 'expected customImage');
    assert.equal(setting.customImage.directPath, '/v/t62.12345-24/test-wallpaper.enc?ccb=11-4&oh=test');
    assert.equal('url' in setting.customImage, false, 'customImage must not include a url field');
    assert.ok(Math.abs((setting.customImage.dimLevel ?? 0) - 0.18) < 1e-6);

    const plainSha256 = crypto.createHash('sha256').update(originalBytes).digest();
    assert.deepEqual(Buffer.from(setting.customImage.fileSha256!), plainSha256);
    assert.deepEqual(Buffer.from(setting.customImage.fileEncSha256!), actualEncSha256);

    // Verify encrypted payload MAC and decryption using WhatsApp Chat Wallpaper Keys.
    const { iv, cipherKey, macKey } = await getMediaKeys(setting.customImage.mediaKey!, 'chat-wallpaper-image' as any);
    const ciphertext = capturedEncBytes.subarray(0, capturedEncBytes.length - 10);
    const mac = capturedEncBytes.subarray(capturedEncBytes.length - 10);
    const expectedMac = crypto.createHmac('sha256', macKey).update(iv).update(ciphertext).digest().subarray(0, 10);
    assert.deepEqual(mac, expectedMac, 'HMAC-SHA256 truncated MAC must match');

    const decipher = crypto.createDecipheriv('aes-256-cbc', cipherKey, iv);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    assert.deepEqual(decrypted, originalBytes, 'decrypted bytes must match original JPEG');

    // Verify protobuf encode/decode round-trip.
    const encoded = proto.Message.encode(message).finish();
    const decoded = proto.Message.decode(encoded);
    assert.equal(decoded.protocolMessage?.type, proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING);
    assert.equal(decoded.protocolMessage?.chatThemeSetting?.colorSchemeId, 'Royal-Blue');
    assert.equal(
      decoded.protocolMessage?.chatThemeSetting?.customImage?.directPath,
      '/v/t62.12345-24/test-wallpaper.enc?ccb=11-4&oh=test'
    );
    assert.ok(Math.abs((decoded.protocolMessage?.chatThemeSetting?.customImage?.dimLevel ?? 0) - 0.18) < 1e-6);
    assert.deepEqual(Buffer.from(decoded.protocolMessage!.chatThemeSetting!.customImage!.fileSha256!), plainSha256);
    assert.deepEqual(Buffer.from(decoded.protocolMessage!.chatThemeSetting!.customImage!.fileEncSha256!), actualEncSha256);
  } finally {
    fs.rmSync(jpegPath, { force: true });
    if (capturedEncPath) fs.rmSync(capturedEncPath, { force: true });
  }
});

test('chatTheme cleans up encrypted temp file when upload fails and validates inputs', async () => {
  const jpegPath = await createTempJpeg();
  let capturedEncPath = '';

  try {
    await assert.rejects(
      generateWAMessageContent(
        {
          chatTheme: {
            colorScheme: 'Royal-Blue',
            wallpaper: {
              type: 'custom',
              image: { url: jpegPath },
              dim: 0.18
            }
          }
        } as any,
        {
          jid: '120363000000000001@g.us',
          upload: async (filePath: string) => {
            capturedEncPath = filePath;
            throw new Error('simulated upload failure');
          }
        } as any
      ),
      /simulated upload failure/
    );
    assert.ok(capturedEncPath);
    assert.equal(fs.existsSync(capturedEncPath), false, 'temp file must be deleted on upload error');

    await assert.rejects(
      generateWAMessageContent(
        {
          chatTheme: {
            colorScheme: 'Royal-Blue',
            wallpaper: { type: 'custom', image: { url: jpegPath }, dim: 0.18 }
          }
        } as any,
        {
          jid: '120363000000000001@g.us',
          upload: async () => ({})
        } as any
      ),
      /no directPath/
    );

    await assert.rejects(
      generateWAMessageContent(
        {
          chatTheme: {
            colorScheme: 'Royal-Blue',
            wallpaper: { type: 'custom', image: { url: jpegPath }, dim: 1.5 }
          }
        } as any,
        {
          jid: '120363000000000001@g.us',
          upload: async () => ({ directPath: '/unused' })
        } as any
      ),
      /wallpaper\.dim/
    );

    await assert.rejects(
      generateWAMessageContent(
        {
          chatTheme: {
            colorScheme: 'Royal-Blue'
          }
        } as any,
        {
          jid: '120363000000000001@newsletter'
        } as any
      ),
      /individual chats and groups/
    );

    const clearMsg = await generateWAMessageContent(
      { chatTheme: false } as any,
      { jid: '120363000000000001@g.us' } as any
    );
    assert.equal(clearMsg.protocolMessage?.type, proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING);
    assert.equal(clearMsg.protocolMessage?.chatThemeSetting?.clearTheme, true);
  } finally {
    fs.rmSync(jpegPath, { force: true });
    if (capturedEncPath) fs.rmSync(capturedEncPath, { force: true });
  }
});

test('chatTheme auto-syncs settingTimestampMs with serverTimeOffsetMs and awaits server ACK', async () => {
  const offsetMs = -600_000;
  const before = Date.now();
  const shiftedMsg = await generateWAMessageContent(
    { chatTheme: { colorScheme: 'Royal-Blue' } } as any,
    { jid: '120363000000000001@g.us', serverTimeOffsetMs: offsetMs } as any
  );
  const after = Date.now();
  const ts = Number(shiftedMsg.protocolMessage?.chatThemeSetting?.settingTimestampMs);
  assert.ok(ts >= before + offsetMs - 10 && ts <= after + offsetMs + 10, `expected offset timestamp, got ${ts}`);

  const invalidOffsetBefore = Date.now();
  const fallbackMsg = await generateWAMessageContent(
    { chatTheme: { colorScheme: 'Royal-Blue' } } as any,
    { jid: '120363000000000001@g.us', serverTimeOffsetMs: Number.NaN } as any
  );
  const invalidOffsetAfter = Date.now();
  const fallbackTs = Number(fallbackMsg.protocolMessage?.chatThemeSetting?.settingTimestampMs);
  assert.ok(fallbackTs >= invalidOffsetBefore && fallbackTs <= invalidOffsetAfter);

  const socketSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'node_modules/@whiskeysockets/baileys/lib/Socket/socket.js'),
    'utf8'
  );
  assert.match(socketSrc, /getServerTimeOffsetMs:\s*\(\)\s*=>\s*serverTimeOffsetMs/);

  const sendSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'node_modules/@whiskeysockets/baileys/lib/Socket/messages-send.js'),
    'utf8'
  );
  assert.match(sendSrc, /serverTimeOffsetMs:\s*getServerTimeOffsetMs\?\.\(\)/);
  assert.match(sendSrc, /isChatThemeMsg\s*\?\s*\{\s*awaitServerAck:\s*true\s*\}/);
  assert.match(sendSrc, /HIDDEN_PROTOCOL_TYPES\s*=\s*new Set\(\[[\s\S]*?CHAT_THEME_SETTING[\s\S]*?\]\)/);
  assert.match(
    sendSrc,
    /const getEncMediaType[\s\S]*?protocolMessage\?\.type === proto\.Message\.ProtocolMessage\.Type\.CHAT_THEME_SETTING\)\s*return 'chat_theme';/
  );
  assert.match(
    sendSrc,
    /const getMediaType[\s\S]*?protocolMessage\?\.type === proto\.Message\.ProtocolMessage\.Type\.CHAT_THEME_SETTING\)\s*\{\s*return 'chat_theme';/
  );
});

