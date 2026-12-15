// Video -> GIF / MP4 with the brief's caps (ขั้นที่ 4 "เพดานขนาดไฟล์", L639):
//   GIF of a Test Case or a GPU scene: 10 fps · 960 px wide · <= 3 MB · <= 20 s (all GIFs <= 90 MB)
//   vast_backcheck.mp4: H.264 · 1280 x 720 · <= 10 MB · <= 60 s
// A clip longer than the cap is sped up to fit (whole story kept, still 10 fps); over 3 MB the palette is cut
// (256 -> 16 colours), never the fps or the width. Every result is probed back (width, fps, frames, bytes).
// Usage: import { toGif, toMp4, probe, mediaDuration } from './lib/gif.mjs'  (needs ffmpeg + ffprobe on PATH,
// or FFMPEG / FFPROBE env).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';
export const GIF_CAP = { fps: 10, width: 960, maxBytes: 3 * 1024 * 1024, maxSec: 20, totalBytes: 90 * 1024 * 1024 };
export const MP4_CAP = { width: 1280, height: 720, maxBytes: 10 * 1024 * 1024, maxSec: 60 };
const COLORS = [256, 128, 64, 32, 16];

/** seconds of a video by decoding it (Playwright webm files have no duration in their header) */
export async function mediaDuration(file) {
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'],
    { maxBuffer: 64 * 1024 * 1024 }).catch((e) => ({ stderr: String(e.stderr || '') }));
  const times = [...String(stderr).matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (!times.length) throw new Error(`cannot read the duration of ${file}`);
  const [, h, m, s] = times[times.length - 1];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

/** {width, height, fps, frames, seconds, bytes, codec} of a GIF / MP4 (frames counted by decoding) */
export async function probe(file) {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries',
    'stream=codec_name,width,height,r_frame_rate,avg_frame_rate,nb_read_frames:format=duration', '-of', 'json', file]);
  const j = JSON.parse(stdout);
  const s = j.streams[0];
  const rate = (r) => { const [a, b] = String(r || '0/1').split('/').map(Number); return b ? a / b : 0; };
  const fps = rate(s.avg_frame_rate) || rate(s.r_frame_rate);
  const frames = Number(s.nb_read_frames);
  return { codec: s.codec_name, width: s.width, height: s.height, fps: Math.round(fps * 1000) / 1000, frames,
    seconds: fps ? frames / fps : Number(j.format?.duration), bytes: fs.statSync(file).size };
}

/**
 * Clips -> one GIF within the caps. clips = [{ file, from?, to? }] (seconds inside each file), played one after
 * the other. Returns { out, bytes, colors, seconds, speed, sourceSeconds, width, fps, frames }.
 */
export async function toGif(clips, out, opts = {}) {
  const cap = { ...GIF_CAP, ...opts };
  const parts = [];
  for (const c of clips) {
    const dur = c.to !== undefined && c.from !== undefined ? c.to - c.from : (await mediaDuration(c.file)) - (c.from || 0);
    if (dur > 0.05) parts.push({ ...c, dur });
  }
  if (!parts.length) throw new Error('nothing to put in the GIF');
  const total = parts.reduce((a, p) => a + p.dur, 0);
  const speed = total > cap.maxSec ? total / (cap.maxSec - 0.1) : 1;   // keep the whole story, still <= maxSec
  const H = opts.height || Math.round((cap.width * 9) / 16 / 2) * 2;
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const p of parts) {
    if (p.from) args.push('-ss', String(p.from));
    args.push('-t', String(p.dur), '-i', p.file);
  }
  const fit = parts.length > 1
    ? `scale=${cap.width}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${cap.width}:${H}:(ow-iw)/2:(oh-ih)/2`
    : `scale=${cap.width}:-2:flags=lanczos`;
  const chains = parts.map((_, i) => `[${i}:v]setpts=(PTS-STARTPTS)/${speed.toFixed(6)},${fit},setsar=1[v${i}]`);
  const joined = parts.length > 1 ? `${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[cat];[cat]` : '[v0]';
  let last = null;
  for (const colors of COLORS) {
    const graph = `${chains.join(';')};${joined}fps=${cap.fps},split[a][b];` +
      `[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
    await run(FFMPEG, [...args, '-filter_complex', graph, '-t', String(cap.maxSec), '-loop', '0', out], { maxBuffer: 64 * 1024 * 1024 });
    const pr = await probe(out);
    last = { out, colors, speed: Math.round(speed * 1000) / 1000, sourceSeconds: Math.round(total * 100) / 100, ...pr };
    if (pr.bytes <= cap.maxBytes) return last;
  }
  throw new Error(`${out} is still ${last.bytes} bytes with ${last.colors} colours (> ${cap.maxBytes})`);
}

/** check a finished GIF against the caps -> list of problems ([] = fine) */
export async function checkGif(file, cap = GIF_CAP) {
  const p = await probe(file);
  const bad = [];
  if (p.width !== cap.width) bad.push(`width ${p.width} != ${cap.width}`);
  if (Math.abs(p.fps - cap.fps) > 0.01) bad.push(`fps ${p.fps} != ${cap.fps}`);
  if (p.seconds > cap.maxSec + 1e-6) bad.push(`${p.seconds.toFixed(2)} s > ${cap.maxSec} s`);
  if (p.bytes > cap.maxBytes) bad.push(`${p.bytes} bytes > ${cap.maxBytes}`);
  return { ...p, problems: bad };
}

/** webm -> H.264 MP4 1280 x 720, <= 10 MB (crf 28, then 32, 36), <= 60 s: sped up to fit (whole video kept), or
 *  cut at 60 s with opts.cut */
export async function toMp4(input, out, opts = {}) {
  const cap = { ...MP4_CAP, ...opts };
  const dur = await mediaDuration(input);
  const speed = !opts.cut && dur > cap.maxSec ? dur / (cap.maxSec - 0.5) : 1;
  const vf = `${speed > 1 ? `setpts=PTS/${speed.toFixed(6)},` : ''}` +
    `scale=${cap.width}:${cap.height}:force_original_aspect_ratio=decrease,pad=${cap.width}:${cap.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  let last = null;
  for (const crf of [28, 32, 36]) {
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-t', String(cap.maxSec), '-vf', vf,
      '-r', '25', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out],
    { maxBuffer: 64 * 1024 * 1024 });
    last = { out, crf, speed: Math.round(speed * 1000) / 1000, sourceSeconds: Math.round(dur * 100) / 100, ...(await probe(out)) };
    if (last.bytes <= cap.maxBytes) return last;
  }
  throw new Error(`${out} is ${last.bytes} bytes even at crf 36`);
}

/** sum of the bytes of every *.gif in a folder (brief: all GIFs <= 90 MB) */
export function gifTotalBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter((f) => f.endsWith('.gif')).reduce((a, f) => a + fs.statSync(`${dir}/${f}`).size, 0);
}
