// Makes menu music with Google's Lyria 3.5 (about 8 cents a track; each run costs money). Run from the repo folder: node scripts/music.mjs [name ...]   Saves public/music/NAME.mp3.   Key: config.json apiKeys.google (never printed).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const key = JSON.parse(readFileSync('config.json')).apiKeys.google;
const KEEP = 'Instrumental only, no vocals, no choir, no spoken words. About two minutes. Slow, around 60 BPM, D minor. Dark, cold and patient, never heroic or triumphant, no big melody: background music for a game menu that can loop without tiring. Starts and ends quietly on the same low drone.';
export const TRACKS = {
  march: 'An original piece: soldiers drilling somewhere far off on a dead world. A dry field snare taps a slow, sparse pattern with long silences between phrases. Under it a deep cold synthesizer drone and slow low brass swells like a ship\'s horn. Occasional metallic creaks and faint radio hiss.',
  signal: 'Eerie deep-space ambience with a military undertone. A low pulsing sub-bass like a heartbeat, glassy high synthesizer tones that drift in and out of tune, a lonely repeating three-note signal like sonar. Every so often a single heavy timpani strike and a short muted snare roll, as if an army is waiting.',
  iron: 'Cold low strings (cellos and double basses) holding tense, dissonant chords, with a slow relentless war drum, two deep hits and a pause, like heavy machines walking. A dark analogue synthesizer drone underneath, muted French horns answering each other across a great distance, wind over ice.',
};
if (import.meta.url === `file://${process.argv[1]}`.replace(/ /g, '%20')) {
  mkdirSync('public/music', { recursive: true });
  for (const n of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TRACKS)) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', { method: 'POST', headers: { 'x-goog-api-key': key, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'lyria-3.5', input: `${TRACKS[n]} ${KEEP}` }) });
    const j = await r.json();
    if (!r.ok) { console.log(n, 'failed', r.status, JSON.stringify(j.error || j).slice(0, 400)); continue; }
    const a = (j.steps || []).flatMap(s => s.content || []).find(c => c.type === 'audio');
    if (!a) { console.log(n, 'no audio', JSON.stringify(j).slice(0, 400)); continue; }
    const bytes = Buffer.from(a.data, 'base64'); writeFileSync(`public/music/${n}.mp3`, bytes);
    console.log(n, 'saved', (bytes.length / 1e6).toFixed(1), 'MB', a.mime_type || '');
  }
}
