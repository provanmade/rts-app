import { readFileSync, writeFileSync } from 'node:fs';
const key = JSON.parse(readFileSync('config.json')).apiKeys.google;
const S = '/private/tmp/claude-501/s/175801287929/scratchpad/';
export async function say(text, voiceName, out) {
  for (;;) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } } }) });
    const j = await r.json();
    if (r.status === 429) { await new Promise(q => setTimeout(q, 30000)); continue; }
    if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 400));
    const wav = Buffer.from(j.candidates[0].content.parts.find(q => q.inlineData).inlineData.data, 'base64');
    writeFileSync(out, wav); const at = wav.indexOf('data'); return (wav.length - at - 8) / 2 / wav.readUInt32LE(24);
  }
}
if (process.argv[2] === 'try') {
  const L = 'Third battalion went quiet out here a year ago. We found them. Our machines, our markings. They raised their guns before we did.';
  const T = { a: `Say this urgently, voice tight and strained, a field commander under fire: "${L}"`, b: `[urgent, strained, low and hard] ${L}`, c: `Read the following transcript aloud in a tense, grim, urgent voice. Speak only the transcript.\n\nTranscript:\n${L}`, plain: L };
  for (const [k, t] of Object.entries(T)) { console.log(k, (await say(t, 'Charon', `${S}try_${k}.wav`)).toFixed(1), 's'); await new Promise(q => setTimeout(q, 6500)); }
}
