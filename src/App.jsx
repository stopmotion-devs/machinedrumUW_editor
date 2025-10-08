import React, { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { saveAs } from "file-saver";

/**
 * MACHINEDRUM SAMPLE BANK CREATOR/EDITOR
 * Reset to your provided baseline, with minimal fixes:
 * - Playhead + tail only render while playing (no stray line).
 * - Single-playback guarded; spacebar toggles play/stop cleanly.
 *
 * + Export button + ZIP creation (flat root with numbered WAVs only).
 * + Home page playback + RAM bar reflect committed edits/rates.
 * + Header tweak: only the title text is nudged down (logo unchanged).
 */

const PALETTE = {
  brushedSilver: "#C9C9C7",
  darkCharcoal: "#3A3A3A",
  accentRed: "#E23C2E",
  lcdOrange: "rgba(255,59,29,0.75)", // 75% opacity everywhere
  offWhite: "#EDEBE7",
  slate: "#3A3A3A",
};

const CSS = `
  :root{
    --page-m: 12px;
    --page-pad: 16px;
    --gap: 12px;
    --frame-max-w: 1760px;

    --silver: ${PALETTE.brushedSilver};
    --charcoal: ${PALETTE.darkCharcoal};
    --charcoal-45: rgba(58,58,58,0.45);
    --accent-red: ${PALETTE.accentRed};
    --off-white: ${PALETTE.offWhite};
    --slate: ${PALETTE.slate};
    --lcd: ${PALETTE.lcdOrange};

    --title: 22px;
    --sub: 13px;
    --ram: 12px;

    --slotLabel: 11px;
    --slotHeadH: 26px;

    --btnRowH: 30px;
    --btnFont: 12px;

    --ctrlH: 34px;
    --ctrlFont: 13px;
  }

  *{ box-sizing:border-box; }
  html, body, #root{ height:100%; }
  body{
    margin:0;
    background:#fff;
    color:var(--slate);
    font-family: ui-sans-serif,-apple-system,Segoe UI,Roboto,Helvetica,Arial,"Apple Color Emoji","Segoe UI Emoji";
    overflow-x:hidden;
  }

  .app{ min-height:100vh; display:grid; grid-template-rows:auto 1fr; overflow:hidden; }

  /* Header */
  .app-header{
    background:var(--silver);
    border-bottom:1px solid var(--charcoal-45);
    padding:10px 0;
    width:100vw;
    margin-left:calc(50% - 50vw);
    margin-right:calc(50% - 50vw);
  }
  .header-inner{
    width:min(calc(100vw - 24px), var(--frame-max-w));
    margin:0 auto;
    padding:0 var(--page-pad);
    display:grid;
    grid-template-columns:minmax(0,1fr) auto;
    align-items:center; gap:12px;
  }
  .title-wrap{ display:flex; flex-direction:column; gap:6px; min-width:0; }
  .title{
    font-size:var(--title); font-weight:800; letter-spacing:.2px;
    text-transform:uppercase;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
    color:var(--slate);
    line-height:1.15;
    display:flex; align-items:center; /* keep row layout with logo */
    /* removed transform from here so logo doesn't move */
  }
  .title .title-text{
    display:inline-block;
    transform: translateY(9px); /* nudge ONLY the text down */
  }
  .sub{ font-size:var(--sub); line-height:1.25; color:var(--slate); }
  .ram{
    width:clamp(240px, 28vw, 360px);
    height:26px; background:var(--charcoal);
    position:relative; overflow:hidden; border-radius:4px;
    flex:0 0 auto;
  }
  .ram > .fill{ position:absolute; inset:0 auto 0 0; width:0%; background:var(--accent-red); }
  .ram > .txt{ position:absolute; inset:0; display:grid; place-items:center; color:#fff; font-weight:800; font-size:var(--ram); }

  @media (max-width: 1700px){
    .header-inner{ grid-template-columns:1fr; row-gap:8px; }
    .ram{ width:clamp(220px, 60vw, 360px); }
  }

  .page{
    width:min(calc(100vw - 24px), var(--frame-max-w));
    margin:var(--page-m) auto;
    padding:var(--page-pad);
    background:#fff;
    display:flex; align-items:stretch; justify-content:stretch;
    overflow:hidden;
    box-shadow:0 10px 30px rgba(0,0,0,0.08);
    container-type:inline-size; container-name:page;
  }

  .grid{
    width:100%;
    height:100%;
    display:grid;
    grid-template-columns:repeat(12, minmax(0,1fr));
    grid-template-rows:repeat(4, minmax(0,1fr));
    gap:var(--gap);
  }

  .slot{
    border:1px solid var(--slate);
    background:#fff;
    display:grid;
    grid-template-rows: var(--slotHeadH) 1fr calc(var(--btnRowH) + 12px);
    min-width:0; min-height:0; overflow:hidden; border-radius:0;
  }
  .slot-head{
    background:var(--slate); color:#fff;
    display:flex; align-items:center; justify-content:center;
    font-family: ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
    font-size:var(--slotLabel); font-weight:700; letter-spacing:.4px;
    border-bottom:1px solid var(--charcoal-45);
  }

  .slot-body{ min-height:0; min-width:0; padding:6px; display:flex; align-items:center; justify-content:center; }

  .drop-panel{
    width:100%; height:100%;
    background: var(--off-white);
    border:2px dotted rgba(58,58,58,0.9);
    display:flex; align-items:center; justify-content:center;
    cursor:pointer; user-select:none; position:relative;
  }
  .drop-panel.loaded{ background: var(--lcd); }
  .drop-text{ text-transform:uppercase; font-weight:800; letter-spacing:.6px; color:var(--slate); white-space:nowrap; line-height:1; font-size:12px; }
  .miniwave{ position:absolute; inset:6px; display:block; width:calc(100% - 12px); height:calc(100% - 12px); }
  .miniwave canvas{ width:100%; height:100%; display:block; background:transparent; }

  .slot-btns{
    display:grid; grid-template-columns:1fr 1fr;
    gap:8px; padding:6px 10px 10px 10px; background:#fff;
  }
  .btn{
    height:calc(var(--btnRowH) - 2px);
    background:var(--off-white);
    border:1px solid rgba(47,58,72,.55);
    display:flex; align-items:center; justify-content:center;
    font-size:var(--btnFont); font-weight:700; letter-spacing:.6px; text-transform:uppercase;
    color:var(--slate); cursor:pointer; border-radius:0; min-width:0;
  }
  .btn:disabled{ opacity:.5; cursor:not-allowed; }
  .btn:active{ transform:translateY(1px); }

  /* ===== Modal (Edit) ===== */
  .modal-backdrop{
    position:fixed; inset:0; background:rgba(0,0,0,0.5);
    display:flex; align-items:center; justify-content:center;
  }
  .modal{
    width:min( calc(100vw - 48px), 1400px );
    max-height: calc(100vh - 48px);
    background:#fff; border:1px solid var(--slate);
    display:grid; grid-template-rows:auto auto 1fr auto; gap:12px;
    padding:0; overflow:hidden;
  }
  .modal-head{
    background:var(--slate);
    color:${PALETTE.offWhite};
    display:flex; align-items:center; justify-content:space-between; gap:12px;
    padding:10px 14px; border-bottom:1px solid rgba(0,0,0,.2);
    font-weight:800;
  }
  .modal-body{ padding:12px 14px 0 14px; display:flex; flex-direction:column; gap:10px; color:var(--slate); }
  .modal-row{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; color:var(--slate); font-size:var(--ctrlFont); }
  .control{ display:flex; align-items:center; gap:8px; background:${PALETTE.offWhite}; border:1px solid var(--slate); padding:0 8px; color:var(--slate); height: var(--ctrlH); }
  .control label{ font-weight:800; }
  .control select, .control input[type="text"]{ height: calc(var(--ctrlH) - 10px); color: var(--slate); }
  .name-input{ flex:1; border:1px solid var(--slate); padding:0 8px; color:var(--slate); background:#fff; height: var(--ctrlH); }

  .canvas-wrap{
    position:relative;
    background:${PALETTE.offWhite};
    border:1px solid var(--slate);
    height:480px; margin:0 14px 12px 14px;
    user-select: none;
  }
  .wave{
  position:absolute; inset:28px 16px 28px 16px;
  background: var(--lcd);
  cursor: grab;
  overflow: hidden;
  z-index: 0;

  /* prevents browser page scroll/zoom while interacting with waveform */
  touch-action: none;
  overscroll-behavior: contain;
}
  .wave.dragging{ cursor:grabbing; }
  .wave canvas{ width:100%; height:100%; display:block; background:transparent; }

  /* Playhead + LEFT translucent tail (shown only while playing) */
  .playhead{
    position:absolute; top:28px; bottom:28px; width:2px; background:${PALETTE.accentRed};
    pointer-events:none; z-index: 2;
  }
  .tail{
    position:absolute; top:28px; bottom:28px;
    pointer-events:none; z-index: 1;
    background: linear-gradient(to left, rgba(201,201,199,0.30) 0%, rgba(201,201,199,0.0) 100%);
  }

  /* Trim handles fixed at bottom corners */
  .trim-left, .trim-right{
    position:absolute; bottom:20px; width:0; height:0; cursor:ew-resize;
    border-top: 10px solid transparent;
    border-bottom: 10px solid transparent;
    z-index: 3;
  }
  .trim-left{ left:16px;  border-left: 14px solid var(--slate); }  /* ► */
  .trim-right{ right:16px; border-right: 14px solid var(--slate); }/* ◄ */

  .start-end-labels{
    position:absolute; bottom:2px; left:16px; right:16px;
    display:flex; justify-content:space-between;
    color:var(--slate); font-weight:800; font-size:12px; pointer-events:none; z-index: 3;
  }

  .modal-actions{ display:flex; justify-content:space-between; gap:10px; padding:0 14px 14px 14px; }
  .btn-ghost{ background:#fff; border:1px solid var(--slate); color:var(--slate); font-weight:700; padding:8px 12px; }
  .btn-primary{ background:${PALETTE.accentRed}; color:#fff; border:none; font-weight:800; padding:8px 12px; }
`;

/* ============================== Audio helpers ============================== */

let sharedAudioCtx = null;
let sharedSource = null;
let currentSlotPlaying = -1;
let blockStartsUntil = 0; // debounce guard

function ensureCtx(){
  if (!sharedAudioCtx) sharedAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return sharedAudioCtx;
}
function stopAllAudio(){
  if (sharedSource) { try{ sharedSource.stop(); }catch{} sharedSource=null; }
  currentSlotPlaying = -1;
}
function canStartNow() {
  const now = performance.now();
  if (now < blockStartsUntil) return false;
  blockStartsUntil = now + 120;
  return true;
}

/* ---- DSP helpers ---- */
function stereoToMonoFloat32(chL, chR) {
  const n = Math.min(chL.length, chR.length);
  const out = new Float32Array(n);
  for (let i=0;i<n;i++) out[i] = 0.5*(chL[i] + chR[i]);
  return out;
}
function resampleLinear(source, srcRate, dstRate) {
  if (srcRate === dstRate) return source;
  const ratio = srcRate / dstRate;
  const outLen = Math.floor(source.length / ratio);
  const out = new Float32Array(outLen);
  for (let i=0;i<outLen;i++){
    const idx = i * ratio;
    const i0 = Math.floor(idx);
    const frac = idx - i0;
    const v0 = source[i0] || 0;
    const v1 = source[i0+1] || 0;
    out[i] = v0 + (v1 - v0) * frac;
  }
  return out;
}
function highpassIIR(input, cutoff, sampleRate) {
  const RC = 1/(2*Math.PI*cutoff), dt = 1/sampleRate, alpha = RC/(RC+dt);
  let y1=0, x1=0;
  const out = new Float32Array(input.length);
  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = alpha * (y1 + x - x1);
    out[i]=y; y1=y; x1=x;
  }
  return out;
}
function designLowpassFIR(sampleRate, cutoffHz, taps=101){
  const M = taps - 1;
  const fc = cutoffHz / sampleRate;
  const h = new Float32Array(taps);
  for (let n=0;n<taps;n++){
    const k = n - M/2;
    const sinc = k === 0 ? 2*Math.PI*fc : Math.sin(2*Math.PI*fc*k)/k;
    const w = 0.5*(1 - Math.cos((2*Math.PI*n)/M));
    h[n] = (sinc * w) / Math.PI;
  }
  return h;
}
function convolveFIR(x, h){
  const y = new Float32Array(x.length);
  for (let n=0;n<x.length;n++){
    let acc = 0;
    for (let k=0;k<h.length;k++){
      const idx = n - k;
      if (idx >= 0) acc += h[k] * x[idx];
    }
    y[n]=acc;
  }
  return y;
}
function biquadHighShelf(input, sampleRate, freq=7000, gainDb=5, Q=Math.SQRT1_2){
  if (gainDb === 0) return input;
  const A = Math.pow(10, gainDb/40);
  const w0 = 2*Math.PI*(freq/sampleRate);
  const alpha = Math.sin(w0)/(2*Q);
  const cosw0 = Math.cos(w0);
  const b0 =    A*((A+1) + (A-1)*cosw0 + 2*Math.sqrt(A)*alpha);
  const b1 = -2*A*((A-1) + (A+1)*cosw0);
  const b2 =    A*((A+1) + (A-1)*cosw0 - 2*Math.sqrt(A)*alpha);
  const a0 =       (A+1) - (A-1)*cosw0 + 2*Math.sqrt(A)*alpha;
  const a1 =  2*((A-1) - (A+1)*cosw0);
  const a2 =       (A+1) - (A-1)*cosw0 - 2*Math.sqrt(A)*alpha;
  const out = new Float32Array(input.length);
  let x1=0,x2=0,y1=0,y2=0;
  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = (b0/a0)*x + (b1/a0)*x1 + (b2/a0)/a0*x2 - (a1/a0)*y1 - (a2/a0)*y2;
    out[i]=y; x2=x1; x1=x; y2=y1; y1=y;
  }
  return out;
}
function biquadPeaking(input, sampleRate, freq=3500, gainDb=1.5, Q=1.0){
  if (gainDb === 0) return input;
  const A = Math.pow(10, gainDb/40);
  const w0 = 2*Math.PI*freq/sampleRate;
  const alpha = Math.sin(w0)/(2*Q);
  const cosw0 = Math.cos(w0);
  const b0 = 1 + alpha*A, b1 = -2*cosw0, b2 = 1 - alpha*A;
  const a0 = 1 + alpha/A, a1 = -2*cosw0, a2 = 1 - alpha/A;
  const out = new Float32Array(input.length);
  let x1=0,x2=0,y1=0,y2=0;
  for (let i=0;i<input.length;i++){
    const x = input[i];
    out[i] = (b0/a0)*x + (b1/a0)*x1 + (b2/a0)/a0*x2 - (a1/a0)*y1 - (a2/a0)*y2;
    x2=x1; x1=x; y2=y1; y1=out[i];
  }
  return out;
}
function normalizeToPeak(input, peakDb=-0.5){
  let peak=0;
  for (let i=0;i<input.length;i++) peak = Math.max(peak, Math.abs(input[i]));
  if (peak === 0) return input;
  const scale = Math.pow(10, peakDb/20) / peak;
  const out = new Float32Array(input.length);
  for (let i=0;i<input.length;i++) out[i] = input[i] * scale;
  return out;
  
} 

// ===== Pre-emphasis / Post-touch tuning for x2 workflow =====
const PREEMPH_FREQ = 8000;            // Hz, shelf corner before decimation
const PREEMPH_DB   = 8.0;             // dB, boost highs so they survive pitch-down on MD
const PREEMPH_Q    = Math.SQRT1_2;    // shelf Q

// Subtle post-touch so browser monitoring isn't overly bright
const POST_SHELF_FREQ = 7000;         // Hz
const POST_SHELF_DB   = 2.0;          // dB
const POST_PEAK1_FREQ = 3500;         // Hz
const POST_PEAK1_DB   = 1.0;          // dB
const POST_PEAK2_FREQ = 120;          // Hz
const POST_PEAK2_DB   = -1.5;         // dB (gentle low tightening)

/* ---- Utility: apply 15 ms linear fades to a region (in-place copy) ---- */
function applyBoundaryFades(region, sampleRate, ms=15){
  const n = region.length;
  if (n === 0) return region;
  const fadeSamp = Math.min(Math.floor((ms/1000)*sampleRate), Math.floor(n/2));
  if (fadeSamp <= 0) return region;
  const out = region.slice(0);
  for (let i=0;i<fadeSamp;i++){
    const g = i / fadeSamp;
    out[i] *= g;
  }
  for (let i=0;i<fadeSamp;i++){
    const g = i / fadeSamp;
    out[n-1-i] *= g;
  }
  return out;
}

function runExportPipelinePreview(mono, sr, opts){
  let region = applyBoundaryFades(mono, sr, 15);
  let out = region;

  if (opts?.x2){
    // Pre-emphasis BEFORE band-limit/decimation to preserve highs for pitch-down on MD
    out = biquadHighShelf(out, sr, PREEMPH_FREQ, PREEMPH_DB, PREEMPH_Q);

    // Band-limit then decimate-by-2 (keeps time halved = speed x2)
    const fir = designLowpassFIR(sr, 0.45 * (sr/4), 101);
    const filtered = convolveFIR(out, fir);
    const dec = new Float32Array(Math.floor(filtered.length/2));
    for (let j=0; j<dec.length; j++) dec[j] = filtered[j*2];
    out = dec;
  }

  // Clean up very low frequencies
  out = highpassIIR(out, 30, sr);

  if (opts?.x2){
    // Gentle post-touch so browser monitoring isn't overly bright
    out = biquadHighShelf(out, sr, POST_SHELF_FREQ, POST_SHELF_DB, Math.SQRT1_2);
    out = biquadPeaking(out, sr, POST_PEAK1_FREQ, POST_PEAK1_DB, 1.0);
    out = biquadPeaking(out, sr, POST_PEAK2_FREQ, POST_PEAK2_DB, 0.7);
  }

  if (opts?.normalize !== false){
    out = normalizeToPeak(out, -0.5);
  }

  const targetSR = (opts?.rate === 22050) ? 22050 : 44100;
  out = resampleLinear(out, sr, targetSR);

  return { data: out, sampleRate: targetSR };
}

function runExportPipelineCommit(mono, sr, opts){
  let region = applyBoundaryFades(mono, sr, 15);
  let out = region;

  if (opts?.x2){
    // Pre-emphasis BEFORE band-limit/decimation (commit path)
    out = biquadHighShelf(out, sr, PREEMPH_FREQ, PREEMPH_DB, PREEMPH_Q);

    const fir = designLowpassFIR(sr, 0.45 * (sr/4), 101);
    const filtered = convolveFIR(out, fir);
    const dec = new Float32Array(Math.floor(filtered.length/2));
    for (let j=0; j<dec.length; j++) dec[j] = filtered[j*2];
    out = dec;
  }

  // Clean up very low frequencies
  out = highpassIIR(out, 30, sr);

  if (opts?.x2){
    // Same gentle post-touch as preview
    out = biquadHighShelf(out, sr, POST_SHELF_FREQ, POST_SHELF_DB, Math.SQRT1_2);
    out = biquadPeaking(out, sr, POST_PEAK1_FREQ, POST_PEAK1_DB, 1.0);
    out = biquadPeaking(out, sr, POST_PEAK2_FREQ, POST_PEAK2_DB, 0.7);
  }

  const targetSR = (opts?.rate === 22050) ? 22050 : 44100;
  out = resampleLinear(out, sr, targetSR);

  if (opts?.normalize !== false){
    out = normalizeToPeak(out, -0.5); // LAST in commit
  }

  return { data: out, sampleRate: targetSR };
}

/* ============================== WAV encoding ============================== */
function float32ToPCM16Buffer(float32) {
  const out = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    let s = Math.max(-1, Math.min(1, float32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
function encodeWavMonoPCM16(float32, sampleRate) {
  const pcm16 = float32ToPCM16Buffer(float32);
  const blockAlign = 2; // mono * 16-bit
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcm16.length * 2;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");

  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < pcm16.length; i++, offset += 2) {
    view.setInt16(offset, pcm16[i], true);
  }

  return new Blob([view], { type: "audio/wav" });
}
function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}

/* ============================== App state ============================== */

const emptySlot = () => ({
  name: "",
  fileName: "",
  rawData: null,
  rawSR: 44100,
  edit: { start: 0, end: 0 },
  opts: { normalize: true, rate: 44100, x2: false },

  procData: null,
  procSR: 44100,

  rev: 0,
});

export default function App(){
  const [slots, setSlots] = useState(()=> Array.from({ length: 48 }, emptySlot));
  const [editing, setEditing] = useState({ open:false, index:-1 });

  const ram = useMemo(()=>{
    let totalSec = 0;
    for (const s of slots){
      if (s.procData && s.procData.length){
        totalSec += s.procData.length / (s.procSR || 44100);
        continue;
      }
      if (s.rawData){
        const sr = s.rawSR || 44100;
        const st = s.edit.start || 0;
        const en = Math.max(st+1, s.edit.end || s.rawData.length);
        const secs = (en - st) / sr;
        const postSecs = s.opts?.x2 ? secs/2 : secs;
        totalSec += postSecs;
      }
    }
    const bytes = Math.ceil(totalSec * 44100 * 1.5);
    const mb = bytes / (1024*1024);
    const pct = Math.min(1, mb / 2.5);
    return { mb: mb.toFixed(2), pct };
  }, [slots]);

  useEffect(()=>{
    const el = document.querySelector(".ram .fill");
    if (el) el.style.width = `${ram.pct*100}%`;
  }, [ram]);

  function toggleSlotPlay(i){
    const s = slots[i];
    if (!s?.rawData && !s?.procData) return;
    if (!canStartNow()) return;

    const ctx = ensureCtx();

    if (currentSlotPlaying === i && sharedSource){
      stopAllAudio();
      return;
    }

    stopAllAudio();

    let preview;
    if (s.procData && s.procData.length){
      preview = { data: s.procData, sampleRate: s.procSR || 44100 };
    } else {
      const st = s.edit.start || 0;
      const en = Math.max(st+1, s.edit.end || s.rawData.length);
      const region = s.rawData.slice(st, en);
      preview = runExportPipelinePreview(region, s.rawSR || 44100, s.opts || {rate:44100});
    }

    const buf = ctx.createBuffer(1, preview.data.length, preview.sampleRate);
    buf.copyToChannel(preview.data, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = ()=> {
      if (sharedSource === src) { sharedSource=null; currentSlotPlaying = -1; }
    };
    src.start();
    sharedSource = src;
    currentSlotPlaying = i;
  }

  function openEdit(i){
    const s = slots[i];
    if (!s.rawData) return;
    stopAllAudio();
    setEditing({ open:true, index:i });
  }
  function closeEdit(){
    stopAllAudio();
    setEditing({ open:false, index:-1 });
  }

  function onCommitEdits(i, nextEdit, nextOpts, nextName){
    setSlots(prev=>{
      const ns = [...prev];
      const s = { ...ns[i] };

      const raw = s.rawData;
      const sr  = s.rawSR || 44100;
      const st  = Math.max(0, (nextEdit?.start ?? s.edit.start) || 0);
      const en  = Math.max(st+1, (nextEdit?.end ?? s.edit.end) || (raw?.length || 0));
      const opts = { ...(s.opts||{}), ...(nextOpts||{}) };

      const region = raw ? raw.slice(st, en) : null;

      if (region && region.length){
        const baked = runExportPipelineCommit(region, sr, opts);

        s.procData = baked.data;
        s.procSR   = baked.sampleRate;

        // Commit to "raw" for home monitoring and RAM calc
        s.rawData  = baked.data;
        s.rawSR    = baked.sampleRate;

        s.edit = { start: 0, end: baked.data.length };

        s.rev = (s.rev || 0) + 1;
      } else {
        s.edit = { ...s.edit, ...nextEdit };
        s.rev = (s.rev || 0) + 1;
      }

      s.opts = opts;
      if (typeof nextName === "string") s.name = nextName;

      ns[i] = s;
      return ns;
    });
    closeEdit();
  }

  // ---------- Export helpers ----------
  function sanitizeName(str) {
    if (!str) return "sample";
    return String(str)
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9 _-]+/g, "")
      .replace(/\s+/g, "_")
      .slice(0, 40);
  }
  function slotPrefix(i) {
    return String(i + 1).padStart(2, "0");
  }
  function buildFileName(i, slotObj) {
    const num = slotPrefix(i);
    const base = sanitizeName(slotObj.name || slotObj.fileName || `slot_${num}`);
    return `${num}_${base}.wav`;
  }

  async function exportSampleBank(){
    try{
      // Gather rendered (committed) content in slot order
      const items = slots.map((s, i)=>({
        i,
        data: s.rawData || s.procData,
        sr: s.rawSR || s.procSR || 44100,
        name: buildFileName(i, s)
      })).filter(x => x.data && x.data.length);

      if (!items.length){
        alert("No samples to export. Load or commit edits first.");
        return;
      }

      // Build a flat zip (no subfolders)
      const zip = new JSZip();

      for (const it of items){
        const wavBlob = encodeWavMonoPCM16(it.data, it.sr);
        zip.file(it.name, wavBlob);
      }

      const blob = await zip.generateAsync({ type:"blob" });

      let zipName = prompt("Name your exported ZIP folder:", "Machinedrum_Samples");

// If the user clicked "Cancel", abort the export
if (zipName === null) return;

// Tidy up the name and fall back if it's empty
zipName = zipName.trim();
if (zipName === "") zipName = "Machinedrum_Samples";

// Ensure .zip extension
if (!zipName.toLowerCase().endsWith(".zip")) zipName += ".zip";

saveAs(blob, zipName);
    }catch(err){
      console.error(err);
      alert("Export failed. Please try again.");
    }
  }

  return (
    <div className="app">
      <style>{CSS}</style>

      <div className="app-header">
        <div className="header-inner">
          <div className="title-wrap">
            <div className="title">
              <img
                src="/MachinedrumLogo.png"
                alt="Machinedrum logo"
                style={{ height: "2.5em", width: "auto", verticalAlign: "middle" }}
              />
              <span className="title-text">&nbsp;SAMPLE EDITOR & BANK CREATOR</span>
            </div>
            <div className="sub">
              Click LOAD or drop samples directly into each slot • Click a loaded waveform to play/stop • Click EDIT to trim, double sample speed and/or adjust sample rates.
            </div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:12,justifyContent:"flex-end"}}>
            <div className="ram" aria-label="Machinedrum RAM usage">
              <div className="fill" />
              <div className="txt">RAM: {ram.mb} / 2.5 MB</div>
            </div>
            <button
              className="btn"
              onClick={exportSampleBank}
              title="Export all committed slot audio into a ZIP"
              style={{ height: 26 }}
            >
              Export Sample Bank
            </button>
          </div>
        </div>
      </div>

      <div className="page">
        <div className="grid">
          {slots.map((slot, i)=>(
            <HomeSlot
              key={i}
              index={i}
              slot={slot}
              onLoad={(files)=>loadIntoSlot(i, files, setSlots)}
              onEdit={()=>openEdit(i)}
              onPlay={()=>toggleSlotPlay(i)}
            />
          ))}
        </div>
      </div>

      {editing.open && (
        <EditModal
          slotIndex={editing.index}
          slot={slots[editing.index]}
          onClose={closeEdit}
          onCommit={onCommitEdits}
        /> 
      )}
    </div>
  );
}


/* ============================== Home Slot ============================== */

function HomeSlot({ index, slot, onLoad, onEdit, onPlay }){
  const num = String(index + 1).padStart(2, "0");
  const inputRef = useRef(null);
  const miniRef = useRef(null);

  function clickLoad(){ inputRef.current?.click(); }

  function prepHiDPICanvas(canvas, cssW, cssH){
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(cssW * dpr));
    canvas.height = Math.max(1, Math.floor(cssH * dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W: cssW, H: cssH };
  }

  function drawMini(){
    const wrap = miniRef.current;
    if (!wrap) return;
    wrap.innerHTML = "";

    const cssW = Math.max(40, Math.floor(wrap.clientWidth));
    const cssH = Math.max(24, Math.floor(wrap.clientHeight));
    const canvas = document.createElement("canvas");
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    wrap.appendChild(canvas);

    prepHiDPICanvas(canvas, cssW, cssH);

    let data = null;
    if (slot.procData && slot.procData.length){
      data = slot.procData;
    } else if (slot.rawData) {
      const trimmed = slot.rawData.slice(slot.edit.start, slot.edit.end || slot.rawData.length);
      data = runExportPipelinePreview(trimmed, slot.rawSR || 44100, slot.opts || { rate:44100 }).data;
    }

    if (data){
      drawWaveCanvas(canvas, data, PALETTE.darkCharcoal, null);
    }
  }

  useEffect(()=>{ drawMini(); /* eslint-disable-next-line */ }, [slot.rawData, slot.procData, slot.edit, slot.opts, slot.rev]);
  useEffect(()=>{
    const onResize = ()=> drawMini();
    window.addEventListener("resize", onResize);
    return ()=> window.removeEventListener("resize", onResize);
  }, []);

  function onDrop(e){
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) onLoad(files);
  }

  function onPanelClick(){
    if (slot.rawData || (slot.procData && slot.procData.length)) onPlay();
    else clickLoad();
  }

  return (
    <div className="slot" onDragOver={e=>e.preventDefault()} onDrop={onDrop}>
      <div className="slot-head">SLOT #{num}</div>

      <div className="slot-body">
        <div
          className={`drop-panel ${slot.rawData || (slot.procData && slot.procData.length) ? "loaded" : ""}`}
          onClick={onPanelClick}
          title={slot.rawData ? "Click to play/stop" : "Click to choose a file or drag & drop here"}
        >
          {(slot.rawData || (slot.procData && slot.procData.length)) ? (
            <div className="miniwave" ref={miniRef} />
          ) : (
            <div className="drop-text">DROP SAMPLE</div>
          )}
        </div>
      </div>

      <div className="slot-btns">
        <button className="btn" onClick={clickLoad}>LOAD</button>
        <button className="btn" onClick={onEdit} disabled={!slot.rawData} title={!slot.rawData ? "Load a sample first" : "Edit this sample"}>EDIT</button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.wav,.aiff,.mp3"
        multiple={false}
        style={{display:"none"}}
        onChange={e=>{
          const files = Array.from(e.target.files || []);
          if (files.length) onLoad(files);
          e.currentTarget.value = "";
        }}
      />
    </div>
  );
}

/* ============================== Decode/load ============================== */

async function decodeFileToMono(file){
  const ctx = ensureCtx();
  const arrayBuf = await file.arrayBuffer();
  const buf = await ctx.decodeAudioData(arrayBuf);
  let mono;
  if (buf.numberOfChannels === 1) {
    mono = buf.getChannelData(0).slice(0);
  } else {
    mono = stereoToMonoFloat32(buf.getChannelData(0), buf.getChannelData(1));
  }
  return { data: mono, sampleRate: buf.sampleRate };
}
function loadIntoSlot(slotIndex, files, setSlots){
  const file = files[0];
  if (!file) return;
  decodeFileToMono(file).then(({data, sampleRate})=>{
    setSlots(prev=>{
      const ns = [...prev];
      const s = { ...(ns[slotIndex] || emptySlot()) };
      s.fileName = file.name;
      s.rawData = data;
      s.rawSR = sampleRate;
      s.edit = { start:0, end:data.length };
      if (!s.opts) s.opts = { normalize:true, rate:44100, x2:false };
      s.procData = null;
      s.procSR = s.opts.rate || 44100;
      s.rev = (s.rev || 0) + 1;
      ns[slotIndex] = s;
      return ns;
    });
  }).catch(()=> alert("Could not decode this audio file."));
}

/* ============================== Edit Modal ============================== */

function EditModal({ slotIndex, slot, onClose, onCommit }){
  const [name, setName] = useState(slot.name || "");
  const [start, setStart] = useState(slot.edit.start || 0);
  const [end, setEnd] = useState(slot.edit.end || (slot.rawData?.length || 0));
  const [opts, setOpts] = useState(slot.opts || { normalize:true, rate:44100, x2:false });

  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0); // 0..1
  const [waveW, setWaveW] = useState(0);
  const [waveH, setWaveH] = useState(0);

  const optsRef = useRef(opts);
  useEffect(()=>{ optsRef.current = opts; }, [opts]);

  const startRef = useRef(start);
  const endRef   = useRef(end);
  useEffect(()=>{ startRef.current = start; }, [start]);
  useEffect(()=>{ endRef.current = end; }, [end]);

  const canvasRef = useRef(null);
  const waveDivRef = useRef(null);

  const data = slot.rawData;
  const sr = slot.rawSR || 44100;

  function prepHiDPICanvas(canvas, cssW, cssH){
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width  = Math.max(1, Math.floor(cssW * dpr));
    canvas.height = Math.max(1, Math.floor(cssH * dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W: cssW, H: cssH };
  }

  // measure and draw once the modal mounts
  useEffect(()=>{
    function measure(){
      if (!waveDivRef.current) return;
      const cssW = waveDivRef.current.clientWidth;
      const cssH = waveDivRef.current.clientHeight;
      setWaveW(cssW); setWaveH(cssH);
      if (canvasRef.current){
        canvasRef.current.style.width = cssW + "px";
        canvasRef.current.style.height = cssH + "px";
        prepHiDPICanvas(canvasRef.current, cssW, cssH);
        drawEditCanvas(canvasRef.current, data, start, end);
      }
    }
    measure();
    const ro = new ResizeObserver(measure);
    if (waveDivRef.current) ro.observe(waveDivRef.current);
    return ()=> ro.disconnect();
    // eslint-disable-next-line
  }, []);

  const dragState = useRef({
    dragging:false,
    kind:null,
    panStartX:0,
    start0:0,
    end0:0,
    justDragged:false,
    anchorX:0,
    lastX:0
  });

  // === Keyboard: ESC closes, SPACE play/stop, ENTER commits ===
  const spaceHeld = useRef(false);
  useEffect(()=>{
    function onKeyDown(e){
      if (e.key === "Escape"){
        if (!dragState.current.dragging) onClose();
      }
      if (e.code === "Space"){
        if (!spaceHeld.current){
          e.preventDefault();
          spaceHeld.current = true;
          togglePlay(optsRef.current);
        } else {
          e.preventDefault();
        }
      }
      if (e.key === "Enter" && !dragState.current.dragging){
        e.preventDefault();
        onCommit(slotIndex, { start, end }, optsRef.current, name);
      }
    }
    function onKeyUp(e){
      if (e.code === "Space") spaceHeld.current = false;
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return ()=>{
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onClose, onCommit, slotIndex, start, end, name]);

  // === Zoom with mouse wheel / trackpad pinch ===
  function onWaveWheel(e){
    if (!data || !canvasRef.current) return;

    e.preventDefault();
    e.stopPropagation();

    const delta  = e.deltaY;                  // negative => zoom in
    const factor = Math.exp(delta * 0.0012);  // smooth exponential scaling

    const selStart = startRef.current;
    const selEnd   = endRef.current;
    const selLen   = Math.max(1, selEnd - selStart);

    const rect = canvasRef.current.getBoundingClientRect();
    const leftPad  = 16;
    const rightPad = 16;
    const usableW  = Math.max(1, rect.width - leftPad - rightPad);

    const x = Math.max(leftPad, Math.min(rect.width - rightPad, e.clientX - rect.left));
    const focusFrac = (x - leftPad) / usableW; // 0..1

    const MIN = minSelSamples();
    const maxLen = data.length;
    const newLen = Math.min(maxLen, Math.max(MIN, Math.round(selLen * factor)));

    const focus = selStart + focusFrac * selLen;
    let newStart = Math.round(focus - focusFrac * newLen);
    let newEnd   = newStart + newLen;

    if (newStart < 0){ newStart = 0; newEnd = newStart + newLen; }
    if (newEnd > data.length){
      newEnd = data.length;
      newStart = newEnd - newLen;
      if (newStart < 0) newStart = 0;
    }

    setStart(newStart);
    setEnd(newEnd);
  }

  // Stable ref to the wheel handler
  const onWaveWheelRef = useRef(onWaveWheel);
  useEffect(()=>{ onWaveWheelRef.current = onWaveWheel; }, [onWaveWheel]);

  // Attach native wheel listener (passive:false so preventDefault works)
  useEffect(()=>{
    const el = waveDivRef.current;
    if (!el) return;
    const handle = (e)=> {
      e.preventDefault();
      e.stopPropagation();
      onWaveWheelRef.current?.(e);
    };
    el.addEventListener("wheel", handle, { passive:false });
    return ()=> el.removeEventListener("wheel", handle);
  }, []);

  // redraw when selection or canvas size changes
  useEffect(()=>{
    if (!canvasRef.current) return;
    if (waveW && waveH) prepHiDPICanvas(canvasRef.current, waveW, waveH);
    drawEditCanvas(canvasRef.current, data, start, end);
  }, [data, start, end, waveW, waveH]);

  function onBackdropClick(){
    if (!dragState.current.justDragged && !dragState.current.dragging){
      onClose();
    }
  }

  function nearestZeroCrossing(arr, idx, windowSamples=256){
    if (!arr || arr.length===0) return idx;
    let best = idx, bestDist = Infinity;

    let last = arr[Math.max(0, idx)];
    for (let i=idx; i>=Math.max(1, idx - windowSamples); i--){
      const v = arr[i];
      if ((last <= 0 && v >= 0) || (last >= 0 && v <= 0)){
        const d = Math.abs(idx - i);
        if (d < bestDist){ best=i; bestDist=d; }
        break;
      }
      last = v;
    }
    last = arr[Math.min(arr.length-1, idx)];
    for (let i=idx; i<=Math.min(arr.length-2, idx + windowSamples); i++){
      const v = arr[i];
      if ((last <= 0 && v >= 0) || (last >= 0 && v <= 0)){
        const d = Math.abs(idx - i);
        if (d < bestDist){ best=i; bestDist=d; }
        break;
      }
      last = v;
    }
    return best;
  }

  function minSelSamples(){
    const base = data ? Math.max(64, Math.floor((slot.rawSR || 44100) * 0.005)) : 64; // ~5ms, ≥64
    return base;
  }

  function setStartSafe(sample, snap=true){
    if (!data) return;
    const MIN = minSelSamples();
    let s = Math.max(0, Math.min(sample, endRef.current - MIN));
    if (snap) s = nearestZeroCrossing(data, s, 256);
    if (endRef.current - s < MIN) s = endRef.current - MIN;
    s = Math.max(0, s);
    setStart(s);
  }
  function setEndSafe(sample, snap=true){
    if (!data) return;
    const MIN = minSelSamples();
    let e = Math.max(startRef.current + MIN, Math.min(sample, data.length));
    if (snap) e = nearestZeroCrossing(data, e, 256);
    if (e - startRef.current < MIN) e = startRef.current + MIN;
    e = Math.min(data.length, e);
    setEnd(e);
  }

  function onLeftHandleDown(e){
    e.preventDefault();
    dragState.current = {
      ...dragState.current,
      dragging:true,
      kind:"left",
      panStartX:e.clientX,
      start0:startRef.current,
      end0:endRef.current,
      anchorX: e.clientX,
      lastX: e.clientX
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }
  function onRightHandleDown(e){
    e.preventDefault();
    dragState.current = {
      ...dragState.current,
      dragging:true,
      kind:"right",
      panStartX:e.clientX,
      start0:startRef.current,
      end0:endRef.current,
      anchorX: e.clientX,
      lastX: e.clientX
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function onWaveMouseDown(e){
    if (!data) return;
    e.preventDefault();
    dragState.current = { ...dragState.current, dragging:true, kind:"pan", panStartX:e.clientX, start0:startRef.current, end0:endRef.current, lastX:e.clientX };
    waveDivRef.current?.classList.add("dragging");
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function onMouseMove(e){
    if (!dragState.current.dragging) return;
    const rect = canvasRef.current.getBoundingClientRect();

    if (dragState.current.kind === "left" || dragState.current.kind === "right"){
      const fromAnchor = e.clientX - dragState.current.anchorX;
      const sens = Math.min(8, Math.max(0.2, Math.abs(fromAnchor) / 40)); // 0.2..8×
      const dx = e.clientX - dragState.current.lastX;
      dragState.current.lastX = e.clientX;

      const samplesPerPx = (endRef.current - startRef.current) / rect.width;
      const deltaSamples = Math.round(dx * sens * samplesPerPx);
      const snap = !e.metaKey;

      if (dragState.current.kind === "left"){
        setStartSafe(startRef.current + deltaSamples, snap);
      }else{
        setEndSafe(endRef.current + deltaSamples, snap);
      }
      return;
    }

    if (dragState.current.kind === "pan"){
      const pxDelta = e.clientX - dragState.current.panStartX;
      const frac = pxDelta / rect.width;
      const selLen = dragState.current.end0 - dragState.current.start0;
      const deltaSamples = Math.round(frac * selLen);

      let newStart = dragState.current.start0 - deltaSamples;
      let newEnd   = dragState.current.end0   - deltaSamples;
      const MIN = minSelSamples();
      const len = Math.max(MIN, newEnd - newStart);

      if (newStart < 0){ newStart = 0; newEnd = newStart + len; }
      if (newEnd > data.length){ newEnd = data.length; newStart = newEnd - len; if (newStart < 0){ newStart = 0; } }

      setStart(newStart);
      setEnd(newEnd);
      return;
    }
  }

  function onMouseUp(){
    dragState.current.dragging = false;
    dragState.current.kind = null;
    dragState.current.justDragged = true;
    setTimeout(()=>{ dragState.current.justDragged = false; }, 120);
    waveDivRef.current?.classList.remove("dragging");
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  }

  function togglePlay(latestOpts = opts){
    if (!data) return;
    if (!canStartNow()) return;

    // If something is already playing anywhere, stop (treat as toggle-off)
    if (sharedSource){
      stopAllAudio();
      setPlaying(false);
      setPlayhead(0);
      return;
    }

    const stNow = Math.max(0, Math.min(startRef.current, endRef.current-1));
    const enNow = Math.max(stNow+1, Math.min(endRef.current, data.length));
    const region = data.slice(stNow, enNow);

    const preview = runExportPipelinePreview(region, sr, latestOpts);
    const ctx = ensureCtx();
    const buf = ctx.createBuffer(1, preview.data.length, preview.sampleRate);
    buf.copyToChannel(preview.data, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const startT = ctx.currentTime;
    const dur = preview.data.length / preview.sampleRate;
    let raf = 0;

    function tick(){
      if (!sharedSource) return;
      const t = ctx.currentTime - startT;
      const p = Math.min(1, t/dur);
      setPlayhead(p);
      if (canvasRef.current) drawEditCanvas(canvasRef.current, data, startRef.current, endRef.current);
      if (t < dur && sharedSource) raf = requestAnimationFrame(tick);
    }

    src.onended = ()=>{
      cancelAnimationFrame(raf);
      if (sharedSource === src) sharedSource=null;
      setPlaying(false);
      setPlayhead(0);
      if (canvasRef.current) drawEditCanvas(canvasRef.current, data, startRef.current, endRef.current);
    };

    src.start();
    sharedSource = src;
    setPlaying(true);
    tick();
  }

  const durSec = data ? ((end - start)/(slot.rawSR || 44100)).toFixed(3) : "0.000";

  const leftPad = 16;
  const rightPad = 16;
  const usable = Math.max(0, (waveW || 0) - leftPad - rightPad);
  const headPx = leftPad + Math.max(0, Math.min(1, playhead)) * usable;
  const tailMax = 35;
  const tailWidth = Math.max(0, Math.min(tailMax, headPx - leftPad));
  const tailLeft = headPx - tailWidth;

  return (
    <div className="modal-backdrop" onClick={onBackdropClick}>
      <div className="modal" onClick={(e)=>e.stopPropagation()}>
        <div className="modal-head">
          <div>EDIT — SLOT #{String(slotIndex+1).padStart(2,"0")}</div>
          <div style={{opacity:.9, fontWeight:600}}>ESC to close • SPACE to play/stop</div>
        </div>

        <div className="modal-body">
          <div className="modal-row" style={{gap:10}}>
            <input
              className="name-input"
              value={name}
              onChange={e=>setName(e.target.value)}
              placeholder="Name Sample (Slot number prefix added automatically on export)"
              title="Slot number is prefixed automatically on export"
            />
            <div className="control">
              <label>Sample rate:</label>
              <select
                value={opts.rate}
                onChange={e=>setOpts(o=>({...o, rate: parseInt(e.target.value,10)}))}
                style={{border:"1px solid var(--slate)", background:"#fff"}}
              >
                <option value={44100}>44,100 Hz</option>
                <option value={22050}>22,050 Hz (Lo-fi)</option>
              </select>
            </div>
            <div className="control">
              <label><input type="checkbox" checked={opts.normalize!==false} onChange={e=>setOpts(o=>({...o, normalize:e.target.checked}))}/> Normalize</label>
            </div>
            <div className="control">
              <label><input type="checkbox" checked={!!opts.x2} onChange={e=>setOpts(o=>({...o, x2:e.target.checked}))}/> Double speed (x2)</label>
            </div>
            <div className="control" style={{gap:12}}>
              <button className="btn" onClick={()=>togglePlay(opts)} style={{height:"calc(var(--ctrlH) - 2px)", padding:"0 10px"}}>{sharedSource ? "STOP" : "PLAY"}</button>
              <div style={{fontWeight:800}}>Length: {durSec}s</div>
            </div>
          </div>
        </div>

        <div className="canvas-wrap">
          <div className="wave" ref={waveDivRef} onMouseDown={onWaveMouseDown}>
            <canvas ref={canvasRef} />
          </div>

          {/* Tail then playhead — only show while playing */}
          {playing && (
            <>
              <div className="tail"     style={{ left: `${tailLeft}px`,   width: `${tailWidth}px` }} />
              <div className="playhead" style={{ left: `${headPx}px` }} />
            </>
          )}

          {/* Trim handles fixed to bottom corners */}
          <div className="trim-left"  title="Adjust start" onMouseDown={onLeftHandleDown} />
          <div className="trim-right" title="Adjust end"   onMouseDown={onRightHandleDown} />

          <div className="start-end-labels">
            <div>START</div><div>END</div>
          </div>
        </div>

        <div className="modal-actions">
          <div>
            <button className="btn-ghost" onClick={()=>{
              if (!data) return;
              const MIN = 64;
              setStart(0); startRef.current = 0;
              setEnd(Math.max(MIN, data.length)); endRef.current = Math.max(MIN, data.length);
              setPlayhead(0);
            }}>Reset</button>
          </div>
          <div>
            <button className="btn-ghost" onClick={onClose} style={{marginRight:8}}>Close</button>
            <button
              className="btn-primary"
              onClick={()=>onCommit(slotIndex, { start, end }, opts, name)}
            >
              Commit to Slot
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================== Drawing ============================== */

function drawWaveCanvas(canvas, data, strokeColor="#000", bg=null){
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  ctx.clearRect(0,0,W,H);
  if (bg){
    ctx.fillStyle = bg;
    ctx.fillRect(0,0,W,H);
  }
  if (!data || data.length<=1) return;

  const bins = Math.max(1, Math.floor(W)); // one column per pixel (no stationary artifacts)
  const step = Math.max(1, Math.floor(data.length / bins));
  const mid = H/2;

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2;
  for (let i=0;i<bins;i++){
    const i0 = i*step;
    let min=Infinity, max=-Infinity;
    for (let k=0;k<step && (i0+k)<data.length; k++){
      const v = data[i0+k];
      if (v<min) min=v; if (v>max) max=v;
    }
    const x = Math.floor((i/bins)*W)+0.5;
    const y1 = Math.floor(mid + min*mid)+0.5;
    const y2 = Math.floor(mid + max*mid)+0.5;
    ctx.beginPath(); ctx.moveTo(x,y1); ctx.lineTo(x,y2); ctx.stroke();
  }
}

function drawEditCanvas(canvas, raw, start, end){
  const ctx = canvas?.getContext?.("2d");
  if (!ctx) return;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;

  ctx.clearRect(0,0,W,H);
  if (!raw || end <= start) return;

  const selLen = end - start;
  const bins = Math.max(1, Math.floor(W));
  const step = Math.max(1, Math.floor(selLen / bins));
  const mid = H/2;

  ctx.strokeStyle = PALETTE.darkCharcoal;
  ctx.lineWidth = 2;
  for (let i=0;i<bins;i++){
    const i0 = start + i*step;
    if (i0 >= end) break;
    let min=Infinity, max=-Infinity;
    for (let k=0;k<step && (i0+k)<end; k++){
      const v = raw[i0+k];
      if (v<min) min=v; if (v>max) max=v;
    }
    const x = Math.floor((i/bins)*W)+0.5;
    const y1 = Math.floor(mid + min*mid)+0.5;
    const y2 = Math.floor(mid + max*mid)+0.5;
    ctx.beginPath(); ctx.moveTo(x,y1); ctx.lineTo(x,y2); ctx.stroke();
  }
}