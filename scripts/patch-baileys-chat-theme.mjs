import fs from 'node:fs/promises';
import path from 'node:path';

const packageRoot = path.resolve('node_modules/@whiskeysockets/baileys/lib');
const messagesPath = path.join(packageRoot, 'Utils/messages.js');
const defaultsPath = path.join(packageRoot, 'Defaults/index.js');
const themePath = path.join(packageRoot, 'Utils/chat-theme.js');

async function replaceRequired(file, transform, label, validate) {
  const original = await fs.readFile(file, 'utf8');
  const updated = transform(original);
  if (!validate(updated)) {
    throw new Error(`Baileys chat theme patch validation failed: ${label}`);
  }
  if (updated !== original) await fs.writeFile(file, updated, 'utf8');
}

await replaceRequired(messagesPath, source => {
  let next = source;
  if (!next.includes("from './chat-theme.js'")) {
    const importLine = next.match(/^import \{ prepareStickerPackMessage \} from ['"]\.\/sticker-pack\.js['"];?$/m);
    if (!importLine) throw new Error('Baileys messages.js import anchor not found');
    next = next.replace(importLine[0], importLine[0] + "\nimport { prepareChatThemeMessage } from './chat-theme.js';");
  }
  if (!next.includes('prepareChatThemeMessage(message.chatTheme, options)')) {
    const condition = /hasNonNullishProperty\(message,\s*(['"])interactive\1\)/;
    if (!condition.test(next)) {
      const matches = [...next.matchAll(/interactive/g)].slice(0, 5).map(match => next.slice(Math.max(0, match.index - 100), match.index + 120));
      throw new Error('Baileys interactive content condition not found: ' + matches.join(' | '));
    }
    next = next.replace(condition, "hasNonNullishProperty(message, 'chatTheme')) {\n\t\tm.protocolMessage = await prepareChatThemeMessage(message.chatTheme, options)\n\t} else if (hasNonNullishProperty(message, 'interactive')");

  }
  return next;
}, 'message generation', source =>
  source.includes("from './chat-theme.js'") &&
  source.includes('prepareChatThemeMessage(message.chatTheme, options)')
);

await replaceRequired(defaultsPath, source => {
  let next = source;
  if (!next.includes("'chat-wallpaper-image': '/mms/chat-wallpaper-image'")) {
    const pathAnchor = "'group-history': '/mms/group-history',";
    if (!next.includes(pathAnchor)) throw new Error('Baileys media path map anchor not found');
    next = next.replace(pathAnchor, pathAnchor + "\n\t'chat-wallpaper-image': '/mms/chat-wallpaper-image',");
  }
  if (!next.includes("'chat-wallpaper-image': 'Chat Wallpaper'")) {
    const keyAnchor = "'group-history': 'Group History',";
    if (!next.includes(keyAnchor)) throw new Error('Baileys media HKDF map anchor not found');
    next = next.replace(keyAnchor, keyAnchor + "\n\t'chat-wallpaper-image': 'Chat Wallpaper',");
  }
  return next;
}, 'wallpaper media registration', source =>
  source.includes("'chat-wallpaper-image': '/mms/chat-wallpaper-image'") &&
  source.includes("'chat-wallpaper-image': 'Chat Wallpaper'")
);

const themeModule = `import { promises as fs } from 'fs';
import { proto } from 'protococktail';
import { encryptedStream } from './messages-media.js';

const CHAT_THEME_SETTING = proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING;
if (CHAT_THEME_SETTING === undefined) {
  throw new Error('This Baileys build does not expose CHAT_THEME_SETTING');
}

const invalidTheme = message => {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
};

const uploadWallpaper = async (image, options) => {
  const { mediaKey, encFilePath, fileEncSha256, fileSha256 } = await encryptedStream(
    image,
    'chat-wallpaper-image',
    { logger: options.logger, opts: options.options }
  );

  try {
    const { directPath } = await options.upload(encFilePath, {
      fileEncSha256B64: fileEncSha256.toString('base64'),
      mediaType: 'chat-wallpaper-image',
      timeoutMs: options.mediaUploadTimeoutMs
    });

    if (!directPath) throw new Error('The wallpaper upload returned no directPath');
    return { directPath, mediaKey, fileEncSha256, fileSha256 };
  } finally {
    await fs.unlink(encFilePath).catch(err => options.logger?.warn({ err }, 'failed to remove chat wallpaper temp file'));
  }
};

export const prepareChatThemeMessage = async (theme, options) => {
  const { jid } = options;
  if (jid && !(jid.endsWith('@g.us') || jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))) {
    throw invalidTheme('A chat theme can only be set in a group or private chat');
  }

  const chatThemeSetting = { settingTimestampMs: Date.now() };
  if (theme === false) {
    chatThemeSetting.clearTheme = true;
  } else {
    if (!theme || typeof theme !== 'object' || (!theme.colorScheme && !theme.wallpaper)) {
      throw invalidTheme('A chat theme needs a colorScheme or wallpaper. Pass false to remove the theme');
    }

    if (theme.colorScheme) chatThemeSetting.colorSchemeId = theme.colorScheme;

    if (theme.wallpaper) {
      if (theme.wallpaper.type !== 'custom') {
        throw invalidTheme('This Baileys compatibility patch supports custom chat wallpapers');
      }

      const dim = theme.wallpaper.dim;
      if (dim !== undefined && (typeof dim !== 'number' || dim < 0 || dim > 1)) {
        throw invalidTheme('The dim level of a chat theme must be between 0 and 1');
      }

      chatThemeSetting.customImage = await uploadWallpaper(theme.wallpaper.image, options);
      if (dim !== undefined) chatThemeSetting.dimLevel = dim;
      chatThemeSetting.settingTimestampMs = Date.now();
    }
  }

  return { type: CHAT_THEME_SETTING, chatThemeSetting };
};
`;

await fs.writeFile(themePath, themeModule, 'utf8');
console.log('Applied Baileys custom chat wallpaper compatibility patch.');
