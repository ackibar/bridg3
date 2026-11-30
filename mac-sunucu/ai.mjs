// Workers AI'ın yerine Mac'te yerel Whisper (whisper.cpp): ses hiçbir yere gitmez.
// Gelen ses (webm/ogg/mp4) ffmpeg ile 16 kHz wav'a çevrilir, whisper-cli yazıya döker.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const calistir = promisify(execFile);
const bul = (...adaylar) => adaylar.find(a => fs.existsSync(a)) || adaylar[0];

export function yerelAI({ model, ffmpeg, whisper }) {
  ffmpeg ||= bul('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg');
  whisper ||= bul('/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli');
  return {
    async run(_model, { audio, language = 'tr', initial_prompt = '' }) {
      const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-ses-'));
      try {
        const girdi = path.join(dizin, 'girdi'), wav = path.join(dizin, 'ses.wav');
        fs.writeFileSync(girdi, Buffer.from(audio, 'base64'));
        await calistir(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', girdi, '-ar', '16000', '-ac', '1', wav], { timeout: 60000 });
        const { stdout } = await calistir(whisper, ['-m', model, '-l', language, '-nt', '-np', '--prompt', initial_prompt, '-f', wav], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
        return { text: stdout.replace(/\s+/g, ' ').trim() };
      } finally { fs.rmSync(dizin, { recursive: true, force: true }); }
    },
  };
}
