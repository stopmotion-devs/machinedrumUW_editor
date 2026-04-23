import React, { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { saveAs } from "file-saver";
const RAM_LIMIT_BYTES = 2.5 * 1024 * 1024; // Machinedrum ≈ 2.5 MB

/**
 * MACHINEDRUM SAMPLE BANK CREATOR/EDITOR
 * Reset to your provided baseline, with minimal fixes:
 * - Playhead + tail only render while playing (no stray line).
 * - Single-playback guarded; spacebar toggles play/stop cleanly.
 *
 * + Export button + ZIP creation with Wav/ (numbered mono WAVs) and Syx/ (matching SDS dumps).
 * + Home page playback + RAM bar reflect committed edits/rates.
 * + Header tweak: only the title text is nudged down (logo unchanged).
 *
 * + 32 kHz option.
 * + “22,050 Hz” (regular) label without "(Lo-fi)".
 * + “22,050 Hz (LoFi)” option: on EXPORT ONLY -> mono + downsample + normalize.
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
    display:flex; align-items:center;
  }
  .title .title-text{
    display:inline-block;
    transform: translateY(9px);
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

    /* ===== Analysing overlay ===== */
  .busy-backdrop{
    position:fixed; inset:0;
    background:rgba(0,0,0,0.45);
    display:flex; align-items:center; justify-content:center;
    z-index: 9999;
  }
  .busy-panel{
    width:min(calc(100vw - 48px), 520px);
    background:#fff;
    border:1px solid var(--slate);
    padding:14px;
    box-shadow:0 10px 30px rgba(0,0,0,0.18);
  }
  .busy-title{
    font-weight:900;
    letter-spacing:.4px;
    text-transform:uppercase;
    color:var(--slate);
    margin-bottom:10px;
  }
  .busy-bar{
    height:26px;
    background:var(--charcoal);
    border-radius:4px;
    position:relative;
    overflow:hidden;
  }
  .busy-bar > .fill{
    position:absolute; inset:0 auto 0 0;
    width:0%;
    background:var(--accent-red);
  }
  .busy-bar > .txt{
    position:absolute; inset:0;
    display:grid; place-items:center;
    color:#fff;
    font-weight:900;
    font-size:12px;
  }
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
  if (srcRate === dstRate) return source.slice(0);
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
  if (gainDb === 0) return input.slice(0);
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
  let x1=0, x2=0, y1=0, y2=0;

  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = (b0/a0)*x + (b1/a0)*x1 + (b2/a0)*x2 - (a1/a0)*y1 - (a2/a0)*y2;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}
function biquadPeaking(input, sampleRate, freq=3500, gainDb=1.5, Q=1.0){
  if (gainDb === 0) return input.slice(0);
  const A = Math.pow(10, gainDb/40);
  const w0 = 2*Math.PI*freq/sampleRate;
  const alpha = Math.sin(w0)/(2*Q);
  const cosw0 = Math.cos(w0);
  const b0 = 1 + alpha*A, b1 = -2*cosw0, b2 = 1 - alpha*A;
  const a0 = 1 + alpha/A, a1 = -2*cosw0, a2 = 1 - alpha/A;

  const out = new Float32Array(input.length);
  let x1=0, x2=0, y1=0, y2=0;

  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = (b0/a0)*x + (b1/a0)*x1 + (b2/a0)*x2 - (a1/a0)*y1 - (a2/a0)*y2;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}
function normalizeToPeak(input, peakDb=-0.5){
  let peak=0;
  for (let i=0;i<input.length;i++) peak = Math.max(peak, Math.abs(input[i]));
  if (peak === 0) return input.slice(0);
  const scale = Math.pow(10, peakDb/20) / peak;
  const out = new Float32Array(input.length);
  for (let i=0;i<input.length;i++) out[i] = input[i] * scale;
  return out;
}

/* ---- Utility: apply 15 ms linear fades to a region (in-place copy) ---- */
function applyBoundaryFades(region, sampleRate, ms=15){
  const n = region.length;
  if (n === 0) return region.slice(0);
  const fadeSamp = Math.min(Math.floor((ms/1000)*sampleRate), Math.floor(n/2));
  if (fadeSamp <= 0) return region.slice(0);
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

/* ---- Pipelines ---- */
function runExportPipelinePreview(mono, sr, opts){
  let region = applyBoundaryFades(mono, sr, 15);
  let out = region;
  if (opts?.x2){
    const fir = designLowpassFIR(sr, 0.45 * (sr/4), 101);
    const filtered = convolveFIR(out, fir);
    const dec = new Float32Array(Math.floor(filtered.length/2));
    for (let j=0;j<dec.length;j++) dec[j] = filtered[j*2];
    out = dec;
  }
  out = highpassIIR(out, 30, sr);
  if (opts?.x2){
    out = biquadHighShelf(out, sr, 7000, 5.0, Math.SQRT1_2);
    out = biquadPeaking(out, sr, 3500, 1.5, 1.0);
    out = biquadPeaking(out, sr, 120, -2.0, 0.7);
  }
  if (opts?.normalize !== false){
    out = normalizeToPeak(out, -0.5);
  }
  const targetSR =
    opts?.rate === 22050 ? 22050 :
    opts?.rate === 32000 ? 32000 :         // <<< NEW
    44100;
  out = resampleLinear(out, sr, targetSR);
  return { data: out, sampleRate: targetSR };
}

function runExportPipelineCommit(mono, sr, opts){
  let region = applyBoundaryFades(mono, sr, 15);
  let out = region;
  if (opts?.x2){
    const fir = designLowpassFIR(sr, 0.45 * (sr/4), 101);
    const filtered = convolveFIR(out, fir);
    const dec = new Float32Array(Math.floor(filtered.length/2));
    for (let j=0;j<dec.length;j++) dec[j] = filtered[j*2];
    out = dec;
  }
  out = highpassIIR(out, 30, sr);
  if (opts?.x2){
    out = biquadHighShelf(out, sr, 7000, 5.0, Math.SQRT1_2);
    out = biquadPeaking(out, sr, 3500, 1.5, 1.0);
    out = biquadPeaking(out, sr, 120, -2.0, 0.7);
  }
  const targetSR =
    opts?.rate === 22050 ? 22050 :
    opts?.rate === 32000 ? 32000 :         // <<< NEW
    44100;
  out = resampleLinear(out, sr, targetSR);
  if (opts?.normalize !== false){
    out = normalizeToPeak(out, -0.5); // LAST
  }
  return { data: out, sampleRate: targetSR };
}

/* ---- LoFi 22.05 kHz export-only path (mono + downsample + normalize only) ---- */
// NOTE: This is used *only at export time* if the user selected "22,050 Hz (LoFi)".
// No EQ, no highpass, no fades, no x2 compensation here.
function runLofi22050ExportOnly(mono, sr){
  const monoCopy = mono.slice(0);              // already mono in app, but keep copy safe
  const down = resampleLinear(monoCopy, sr, 22050);
  const norm = normalizeToPeak(down, -0.5);
  return { data: norm, sampleRate: 22050 };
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

/* ============================== SDS encode/decode (minimal, self-contained) ============================== */
/*
  Notes:
  - This is a conservative, “universal” SDS v1 single-sample dump.
  - We pack 16-bit mono PCM as 7-bit bytes per SDS (8->7 scheme).
  - We write a simple header with sample length, rate (Hz), name (truncated), and the slot number.
  - Machinedrum/MCL behavior with SDS indexing varies; we still keep filename prefixes for human/tool order.
  - If a receiver rejects the dump, we’ll tweak IDs later (the rest of the app won’t break).
*/

const SDS = {
  // Universal Non-Real-Time
  UNIVERSAL_NON_RT: 0x7E,
  // “All devices” address
  DEV_ALL: 0x7F,
  // SDS sub-IDs (per MMA)
  SUB_SAMPLE_HEADER: 0x01,     // Sample Dump Header
  SUB_SAMPLE_DATA:   0x02,     // Sample Data Packet
  SUB_SAMPLE_EOF:    0x03,     // Sample Dump End Of Sample
  SUB_SAMPLE_ACK:    0x7F,     // Not used here
};

// 8x 7-bit packing (SDS): pack 7 bytes (LSBs only) from 8th "prefix byte" of MSBs.
function pack7bit(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 7) {
    let msb = 0;
    const block = [];
    for (let j = 0; j < 7; j++) {
      const b = bytes[i + j] ?? 0;
      msb |= ((b & 0x80) ? (1 << j) : 0);
      block.push(b & 0x7F);
    }
    out.push(msb, ...block);
  }
  return Uint8Array.from(out);
}

// Unpack SDS 7-bit groups back to 8-bit bytes
function unpack7bit(packed) {
  const out = [];
  for (let i = 0; i < packed.length; i += 8) {
    const msb = packed[i] ?? 0;
    for (let j = 0; j < 7; j++) {
      const b = packed[i + 1 + j];
      if (b == null) break;
      out.push(((msb >> j) & 1 ? 0x80 : 0) | (b & 0x7F));
    }
  }
  return Uint8Array.from(out);
}

// Cheap checksum (7-bit sum) — used by SDS for packets
function sdsChecksum(arr) {
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum = (sum + (arr[i] & 0x7F)) & 0x7F;
  return sum & 0x7F;
}

// Convert Float32 mono [-1..1] -> Int16 PCM buffer (little endian bytes)
function float32ToPCM16LEBytes(f32) {
  const out = new Uint8Array(f32.length * 2);
  let o = 0;
  for (let i = 0; i < f32.length; i++) {
    let s = Math.max(-1, Math.min(1, f32[i]));
    const v = s < 0 ? s * 0x8000 : s * 0x7FFF;
    const n = v | 0;
    out[o++] = n & 0xFF;
    out[o++] = (n >>> 8) & 0xFF;
  }
  return out;
}

// Convert Int16 PCM little-endian bytes back to Float32 mono
function pcm16LEBytesToFloat32(bytes) {
  const n = (bytes.length / 2) | 0;
  const out = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 2) {
    const lo = bytes[j];
    const hi = bytes[j + 1];
    const s = (hi << 8) | lo;
    const val = (s & 0x8000) ? (s | 0xFFFF0000) : s; // sign extend
    out[i] = Math.max(-1, Math.min(1, val / 32768));
  }
  return out;
}

// ---- Public helpers you’ll call ----

// sdsEncodeSample({float32, sampleRate, name, slotNumber}) -> Blob (.syx)
//
// - name: string without numeric prefix (we truncate to 16 ASCII-safe chars in header)
// - slotNumber: 1..48 (we store this in the SDS “sample number” field, 0..127)
function sdsEncodeSample({ float32, sampleRate, name, slotNumber }) {
  const NAME_MAX = 16;
  const safeName = (String(name || "sample")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "_")
    .slice(0, NAME_MAX)).padEnd(NAME_MAX, " ");

  const slot = Math.max(0, Math.min(127, (slotNumber | 0))); // 0..127 per SDS
  const sr = Math.max(8000, Math.min(96000, sampleRate | 0));

  // PCM payload (16-bit LE)
  const pcmLE = float32ToPCM16LEBytes(float32);
  const sampleFrames = (pcmLE.length / 2) | 0; // mono

  const packets = [];

  // 1) Header
  {
    // SDS header data (7-bit clean)
    // We put: sample number, format=16-bit mono, sample rate (Hz), length (frames), name (16 chars)
    // Layout here is a pragmatic encoding often accepted by SDS tools:
    const body = [];
    body.push(slot & 0x7F);              // sample number (receiver may ignore)
    body.push(0x01);                     // format: 1 = 16-bit PCM mono (convention)
    // sample rate 24-bit (Hz) -> 3 bytes (LSB first, 7-bit safe later)
    body.push(sr & 0x7F, (sr >> 7) & 0x7F, (sr >> 14) & 0x7F);
    // length frames 24-bit -> 3 bytes
    body.push(sampleFrames & 0x7F, (sampleFrames >> 7) & 0x7F, (sampleFrames >> 14) & 0x7F);
    // name (16 bytes, 7-bit safe)
    for (let i = 0; i < NAME_MAX; i++) body.push(safeName.charCodeAt(i) & 0x7F);

    const sum = sdsChecksum(body);
    const msg = [0xF0, SDS.UNIVERSAL_NON_RT, SDS.DEV_ALL, SDS.SUB_SAMPLE_HEADER, ...body, sum, 0xF7];
    packets.push(Uint8Array.from(msg));
  }

  // 2) Data packets: chunk raw bytes, pack to 7-bit, each with checksum
  {
    // chunk size before 7-bit packing; we’ll take 7*16 = 112 bytes per packet body (after packing -> 128)
    const CHUNK = 112;
    for (let i = 0; i < pcmLE.length; i += CHUNK) {
      const slice = pcmLE.subarray(i, Math.min(i + CHUNK, pcmLE.length));
      const packed = pack7bit(slice); // yields blocks of 8 bytes per 7 input
      const body = Array.from(packed, b => b & 0x7F);
      const sum = sdsChecksum(body);
      const msg = [0xF0, SDS.UNIVERSAL_NON_RT, SDS.DEV_ALL, SDS.SUB_SAMPLE_DATA, ...body, sum, 0xF7];
      packets.push(Uint8Array.from(msg));
    }
  }

  // 3) End Of Sample
  {
    const body = [slot & 0x7F];
    const sum = sdsChecksum(body);
    const msg = [0xF0, SDS.UNIVERSAL_NON_RT, SDS.DEV_ALL, SDS.SUB_SAMPLE_EOF, ...body, sum, 0xF7];
    packets.push(Uint8Array.from(msg));
  }

  // Concatenate to one .syx
  let total = 0;
  for (const p of packets) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of packets) { out.set(p, o); o += p.length; }
  return new Blob([out], { type: "application/octet-stream" });
}

// sdsDecodeSysex(arrayBuffer) -> { float32, sampleRate, name, slotNumber } | null
//
// Very tolerant parser: looks for header, then data, then EOF; ignores unknown packets.
async function sdsDecodeSysex(arrayBuf) {
  const bytes = new Uint8Array(arrayBuf);
  let i = 0;

  let name = "sample";
  let slotNumber = 0;
  let sampleRate = 44100;

  const dataBlocks = [];

  function readPacketAt(idx) {
    if (bytes[idx] !== 0xF0) return null;
    let j = idx + 1;
    while (j < bytes.length && bytes[j] !== 0xF7) j++;
    if (j >= bytes.length) return null;
    return bytes.subarray(idx, j + 1);
  }

  while (i < bytes.length) {
    if (bytes[i] !== 0xF0) { i++; continue; }
    const pkt = readPacketAt(i);
    if (!pkt) break;
    i += pkt.length;

    if (pkt.length < 6) continue;
    if (pkt[1] !== SDS.UNIVERSAL_NON_RT) continue; // filter other SysEx
    const subId = pkt[3];

    if (subId === SDS.SUB_SAMPLE_HEADER) {
      // parse body (pkt[4.. -2]) ignoring last checksum before F7
      const body = pkt.subarray(4, pkt.length - 2);
      slotNumber = body[0] & 0x7F;
      // body[1] format (ignored)
      const sr0 = body[2] | 0, sr1 = body[3] | 0, sr2 = body[4] | 0;
      sampleRate = (sr0 & 0x7F) | ((sr1 & 0x7F) << 7) | ((sr2 & 0x7F) << 14);
      if (!sampleRate) sampleRate = 44100;

      const nm = [];
      for (let k = 8; k < 24 && k < body.length; k++) {  // 8..23 => 16 chars
          const c = body[k] & 0x7F;
          if (c >= 32 && c <= 126) nm.push(String.fromCharCode(c));
      }
      if (nm.length) name = nm.join("").trim();
    }
    else if (subId === SDS.SUB_SAMPLE_DATA) {
      const body = pkt.subarray(4, pkt.length - 2);
      // Unpack back to 8-bit then append
      const unpacked = unpack7bit(body);
      dataBlocks.push(unpacked);
    }
    else if (subId === SDS.SUB_SAMPLE_EOF) {
      // done
      break;
    }
  }

  if (!dataBlocks.length) return null;

  // Concatenate 8-bit PCM LE bytes, convert to Float32
  let total = 0;
  for (const b of dataBlocks) total += b.length;
  const all = new Uint8Array(total);
  let o = 0;
  for (const b of dataBlocks) { all.set(b, o); o += b.length; }

  // Ensure even length for 16-bit
  const even = all.length & 1 ? all.subarray(0, all.length - 1) : all;
  const f32 = pcm16LEBytesToFloat32(even);
  return { float32: f32, sampleRate, name, slotNumber };
}

/* ============================== App state ============================== */

const emptySlot = () => ({
  name: "",
  fileName: "",
  rawData: null,
  rawSR: 44100,
  edit: { start: 0, end: 0 },
  opts: { normalize: true, rate: 44100, x2: false, lofi22050: false }, // <<< CHANGED

  procData: null,
  procSR: 44100,

  rev: 0,
});

export default function App(){
  const [slots, setSlots] = useState(()=> Array.from({ length: 48 }, emptySlot));
  const [editing, setEditing] = useState({ open:false, index:-1 });

  // NEW: global “Analysing…” overlay state
  const [busy, setBusy] = useState({ on:false, label:"Analysing sample(s)…", pct: 0 });

  const ram = useMemo(()=>{
    let totalBytes = 0;

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];

    // Pick the exact buffer that will be exported for this slot
    let base = null;
    let sr = 44100;

    if (s.procData && s.procData.length) {
      base = s.procData;
      sr = s.procSR || 44100;
    } else if (s.rawData && s.rawData.length) {
      base = s.rawData;
      sr = s.rawSR || 44100;
    } else {
      continue; // empty slot
    }

    let frames = base.length;

    // Export-only LoFi rule (downsample to 22,050 on export)
    if (s?.opts?.lofi22050 && (s?.opts?.rate === 22050)) {
      // We don't need the actual resampled buffer to estimate RAM:
      // length scales proportionally by rate ratio.
      frames = Math.floor(frames * (22050 / sr));
      sr = 22050;
    }

    // Machinedrum memory ~ 12-bit mono => 1.5 bytes per sample frame
    const bytes = Math.ceil(frames * 1.5);
    totalBytes += bytes;
  }

  const mb = totalBytes / (1024 * 1024);
  const pct = Math.min(1, totalBytes / RAM_LIMIT_BYTES);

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

      s.opts = opts; // contains .lofi22050 flag now if set via UI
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
  function stripLeadingIndex(str){
  // Remove "01_", "001-", "7  " etc. at the start, but keep the rest
  return String(str).replace(/^\s*\d{1,3}[_\-\s]+/, "");
  }
  function slotPrefix(i) {
    return String(i + 1).padStart(2, "0");
  }
  
  function buildFileName(i, slotObj) {
  const num = slotPrefix(i);
  const base = sanitizeName(
    stripLeadingIndex(slotObj.name || slotObj.fileName || `slot_${num}`)
  );
  return `${num}_${base}.wav`;
  }

  async function exportSampleBank(){
  try{
    // Prepare items (LoFi override kept exactly as you had it)
    const items = slots.map((s, i)=>{
      const hasData = (s.rawData && s.rawData.length) || (s.procData && s.procData.length);
      if (!hasData) return null;

      let data = s.rawData || s.procData;
      let sr = s.rawSR || s.procSR || 44100;

      if (s?.opts?.lofi22050 && (s?.opts?.rate === 22050)) {
        const lofi = runLofi22050ExportOnly(data, sr);
        data = lofi.data;
        sr = lofi.sampleRate;
      }

      const wavName = buildFileName(i, s);               // e.g. "01_Kick.wav"
      const sdsNameBase = sanitizeName(stripLeadingIndex(s.name || s.fileName || `slot_${String(i+1).padStart(2,"0")}`));
      const slotNumber = i + 1;

      return { i, data, sr, wavName, sdsNameBase, slotNumber };
    }).filter(Boolean);

    if (!items.length){
      alert("No samples to export. Load or commit edits first.");
      return;
    }

    const zip = new JSZip();
    const wavFolder = zip.folder("Wav");
    const syxFolder = zip.folder("Syx");

    for (const it of items){
      // WAV
      const wavBlob = encodeWavMonoPCM16(it.data, it.sr);
      wavFolder.file(it.wavName, wavBlob);

      // SDS (internal name has NO numeric prefix)
      const syxBlob = sdsEncodeSample({
        float32: it.data,
        sampleRate: it.sr,
        name: it.sdsNameBase,       // clean, no number prefix
        slotNumber: it.slotNumber,  // 1..48
      });
      const syxFileName = it.wavName.replace(/\.wav$/i, ".syx");
      syxFolder.file(syxFileName, syxBlob);
    }

    const blob = await zip.generateAsync({ type:"blob" });

    let zipName = prompt("Name your exported ZIP folder:", "Machinedrum_Samples");
    if (zipName === null) return; // respect Cancel

    zipName = zipName.trim();
    if (zipName === "") zipName = "Machinedrum_Samples";
    if (!zipName.toLowerCase().endsWith(".zip")) zipName += ".zip";

    saveAs(blob, zipName);
  }catch(err){
    console.error(err);
    alert("Export failed. Please try again.");
  }
}

// ---------- Page-level batch import (drop WAV/SYX anywhere outside slots) ----------
async function handlePageDrop(e){
  // If the target was a slot, let the slot's own handler run (we only catch drops on the page background)
  if (e.target && e.target.closest && e.target.closest(".slot")) return;

  e.preventDefault();

  const files = Array.from(e.dataTransfer?.files || []);
  if (!files.length) return;

  // --- show analysing overlay ---
  setBusy({ on:true, label:"Analysing sample(s)…", pct: 0 });

  const wavs = files
  .filter(isAudioFile)
  .sort((a,b)=> a.name.localeCompare(b.name, undefined, { numeric:true, sensitivity:"base" }));
  const syxs = files.filter(isSyxFile);

  const totalToProcess = wavs.length + syxs.length;
  let done = 0;

  const bumpProgress = () => {
  done++;
  const pct = totalToProcess ? (done / totalToProcess) * 100 : 100;
  setBusy(b => ({ ...b, on:true, pct }));
  };

  // 1) Decode SYX (we’ll place those with explicit slot numbers first)
  const decodedSyx = [];
  for (const f of syxs){
    try{
      const r = await decodeSyxFile(f);
      if (r) decodedSyx.push({ file: f, ...r });
    }catch{}
    bumpProgress();   // <<< ADD THIS LINE
  }

  // Place SYX with slotNumber (1..48) exactly; others will go to free slots
  setSlots(prev=>{
    const ns = prev.map(s => ({...s}));
    // a) Exact placements
    for (const it of decodedSyx){
      if (it.slotNumber >= 1 && it.slotNumber <= 48){
        const idx = it.slotNumber - 1;
        ns[idx] = {
          ...(ns[idx] || {}),
          fileName: it.name || `slot_${String(idx+1).padStart(2,"0")}.syx`,
          name: it.name || ns[idx]?.name || "",
          rawData: it.data,
          rawSR: it.sampleRate || 44100,
          edit: { start:0, end: it.data.length },
          opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, lofi22050:false },
          procData: null,
          procSR: ns[idx]?.opts?.rate || 44100,
          rev: (ns[idx]?.rev || 0) + 1,
        };
      }
    }
    return ns;
  });

  // b) Place remaining SYX (no slotNumber) and WAVs into next free slots (ordered)
  const syxNoSlot = decodedSyx.filter(it => !(it.slotNumber >=1 && it.slotNumber <=48));

  // Build uniform list for remaining
  const wavDecoded = [];
  for (const f of wavs){
    try{
      const pref = "auto";
      const { data, sampleRate, monoUsed, monoWhy } =
        await decodeAnalyseConvertToMono(f, pref);

      wavDecoded.push({
        file: f,
        data,
        sampleRate,
        monoUsed,
        monoWhy,
        name: f.name.replace(/\.[Ww][Aa][Vv]|\.AIF{1,2}|\.MP3$/i, "")
      });
    }catch{}
    bumpProgress();
  }

  const remainder = [
    ...syxNoSlot.map(it => ({ kind:"syx", name: it.name, data: it.data, sampleRate: it.sampleRate })),
    ...wavDecoded.map(it => ({
      kind:"wav",
      name: it.name,
      data: it.data,
      sampleRate: it.sampleRate,
      monoUsed: it.monoUsed,
      monoWhy: it.monoWhy,
    })),
  ];

  if (!remainder.length){
    setBusy({ on:false, label:"Analysing sample(s)…", pct: 0 });
    return;
  }

  setSlots(prev=>{
    const ns = prev.map(s => ({...s}));
    for (const it of remainder){
      const idx = nextFreeIndex(ns);
      if (idx < 0) break;
      ns[idx] = {
        ...(ns[idx] || {}),
        fileName: (it.kind === "wav" ? it.name + ".wav" : it.name + ".syx"),
        name: it.name || ns[idx]?.name || "",
        rawData: it.data,
        rawSR: it.sampleRate || 44100,
        edit: { start:0, end: it.data.length },
        opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, lofi22050:false },
        procData: null,
        procSR: ns[idx]?.opts?.rate || 44100,
        rev: (ns[idx]?.rev || 0) + 1,
        monoConv: ns[idx]?.monoConv || "auto",
        monoUsed: it.monoUsed || (it.kind === "syx" ? "mono" : "simple"),
        monoWhy:  it.monoWhy  || (it.kind === "syx" ? "Imported from SYX" : ""),
      };
    }
    return ns;
  });

  setBusy({ on:false, label:"Analysing sample(s)…", pct: 0 });
}

  return (
    <div className="app">
      <style>{CSS}</style>

      {busy.on && <BusyOverlay label={busy.label} pct={busy.pct} />}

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

      <div
        className="page"
        onDragOver={(e)=>{ e.preventDefault(); }}
        onDrop={handlePageDrop}
      >
        <div className="grid">
          {slots.map((slot, i)=>(
            <HomeSlot
              key={i}
              index={i}
              slot={slot}
              onLoad={(files)=>loadManyIntoSlots(i, files, setSlots, setBusy)}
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

function BusyOverlay({ label, pct }){
  const safe = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className="busy-backdrop" role="status" aria-live="polite" aria-label={label}>
      <div className="busy-panel">
        <div className="busy-title">{label}</div>
        <div className="busy-bar">
          <div className="fill" style={{ width: `${safe}%` }} />
          <div className="txt">{safe.toFixed(0)}%</div>
        </div>
      </div>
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
        accept="audio/*,.wav,.aiff,.mp3,.syx"
        multiple={true}                  // was false
        style={{display:"none"}}
        onChange={e=>{
          const files = Array.from(e.target.files || []);
          if (files.length) onLoad(files);   // pass ALL files, not just first
          e.currentTarget.value = "";
        }}
      />
    </div>
  );
}

/* ============================== Decode/load ============================== */


// ---------- Batch import helpers (WAV + SYX) ----------
const isAudioFile = (f) => /\.(wav|aif|aiff|mp3)$/i.test(f.name) || (f.type||"").includes("audio");
const isSyxFile   = (f) => /\.syx$/i.test(f.name);

// ---------- Stereo-first pipeline (decode -> analyse -> convert) ----------

function clamp01(x){ return Math.max(0, Math.min(1, x)); }

function lowpassIIR(input, cutoff, sampleRate){
  // Simple one-pole lowpass for analysis/utility
  const dt = 1 / sampleRate;
  const RC = 1 / (2 * Math.PI * cutoff);
  const alpha = dt / (RC + dt);
  const out = new Float32Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i++){
    y = y + alpha * (input[i] - y);
    out[i] = y;
  }
  return out;
}

function rms(arr){
  if (!arr || !arr.length) return 0;
  let s = 0;
  for (let i=0;i<arr.length;i++){
    const v = arr[i];
    s += v*v;
  }
  return Math.sqrt(s / arr.length);
}

function correlationCoefficient(a, b){
  const n = Math.min(a.length, b.length);
  if (n <= 1) return 1;
  let sumAB = 0, sumA2 = 0, sumB2 = 0;
  for (let i=0;i<n;i++){
    const x = a[i];
    const y = b[i];
    sumAB += x*y;
    sumA2 += x*x;
    sumB2 += y*y;
  }
  const denom = Math.sqrt(sumA2 * sumB2) + 1e-12;
  return sumAB / denom;
}

function decimateForAnalysis(ch, maxPoints=65536){
  // Keep analysis lightweight even for long files
  if (!ch || ch.length <= maxPoints) return ch;
  const stride = Math.ceil(ch.length / maxPoints);
  const outLen = Math.floor(ch.length / stride);
  const out = new Float32Array(outLen);
  for (let i=0, j=0; j<outLen; i += stride, j++) out[j] = ch[i] || 0;
  return out;
}

async function decodeToChannels(file){
  const ctx = ensureCtx();
  const arrayBuf = await file.arrayBuffer();

  // decodeAudioData differs slightly between browsers; the Promise form is now common.
  const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
  const sr = audioBuf.sampleRate || 44100;
  const cc = audioBuf.numberOfChannels || 1;

  const left = audioBuf.getChannelData(0).slice(0);
  const right = cc >= 2 ? audioBuf.getChannelData(1).slice(0) : null;

  return { sampleRate: sr, channelCount: cc, left, right };
}

function analyseStereoAndChooseMode(chL, chR, sampleRate){
  // Analyse a decimated copy for speed
  const L = decimateForAnalysis(chL);
  const R = decimateForAnalysis(chR);

  const corr = correlationCoefficient(L, R); // -1..+1

  // Mid/Side energy balance
  const n = Math.min(L.length, R.length);
  const mid = new Float32Array(n);
  const side = new Float32Array(n);
  for (let i=0;i<n;i++){
    const m = 0.5 * (L[i] + R[i]);
    const s = 0.5 * (L[i] - R[i]);
    mid[i] = m;
    side[i] = s;
  }
  const midR = rms(mid);
  const sideR = rms(side);
  const sideRatio = (sideR / (midR + 1e-12));

  // Low-band correlation is a good predictor of “bass disappearing in mono”
  const lowCut = 200;
  const Llow = lowpassIIR(L, lowCut, sampleRate);
  const Rlow = lowpassIIR(R, lowCut, sampleRate);
  const lowCorr = correlationCoefficient(Llow, Rlow);

  // Decision rules (kept deliberately simple + explainable)
  // - If channels are already highly correlated, simple sum is safest and most transparent.
  // - If low band is poorly correlated or overall correlation is negative, protect lows.
  // - Otherwise, prefer “mid-priority” (mostly mid, with anti-cancellation support).
  let chosen = "simple";
  let why = "Stereo is strongly correlated; simple sum is cleanest.";

  if (corr < -0.2 || lowCorr < 0.25){
    chosen = "low-safe";
    why = "Stereo shows low-band or overall phase conflict; using low-safe to avoid bass/weight loss in mono.";
  } else if (sideRatio > 0.6 && corr < 0.75){
    chosen = "mid-priority";
    why = "Stereo has significant side energy; mid-priority keeps center while reducing cancellation.";
  }

  return { corr, lowCorr, sideRatio, chosen, why };
}

function convertStereoToMonoWithMode(mode, chL, chR, sampleRate){
  const n = Math.min(chL.length, chR.length);

  if (mode === "simple"){
    return { mono: stereoToMonoFloat32(chL, chR), monoUsed: "simple", monoWhy: "Simple sum (L+R)/2." };
  }

  if (mode === "low-safe"){
    // Low-safe idea:
    // - Sum lows (more robust perceptually)
    // - For highs, take the channel with stronger high-band energy to avoid comb-cancellation
    const cutoff = 200;
    const Llow = lowpassIIR(chL, cutoff, sampleRate);
    const Rlow = lowpassIIR(chR, cutoff, sampleRate);

    const Lhi = new Float32Array(n);
    const Rhi = new Float32Array(n);
    for (let i=0;i<n;i++){
      Lhi[i] = chL[i] - (Llow[i] || 0);
      Rhi[i] = chR[i] - (Rlow[i] || 0);
    }

    const LhiR = rms(Lhi);
    const RhiR = rms(Rhi);
    const pickLeft = LhiR >= RhiR;

    const mono = new Float32Array(n);
    for (let i=0;i<n;i++){
      const lowMid = 0.5 * ((Llow[i] || 0) + (Rlow[i] || 0));
      const hi = pickLeft ? (Lhi[i] || 0) : (Rhi[i] || 0);
      mono[i] = lowMid + hi;
    }

    return {
      mono,
      monoUsed: "low-safe",
      monoWhy: `Low-safe: summed lows + highs taken mostly from the ${pickLeft ? "Left" : "Right"} channel to reduce cancellation.`
    };
  }

  // mid-priority
  {
    // Mid-priority idea:
    // - Start with mid (L+R)/2
    // - If there is side energy, add a small amount of side *magnitude* so cancellations don’t hollow the sound.
    //   (This is not “stereo”; it’s a mono reinforcement.)
    const mono = new Float32Array(n);
    const k = 0.35; // conservative reinforcement
    for (let i=0;i<n;i++){
      const m = 0.5 * (chL[i] + chR[i]);
      const s = 0.5 * (chL[i] - chR[i]);
      const reinforce = k * Math.sign(m === 0 ? (chL[i] + chR[i]) : m) * Math.abs(s);
      mono[i] = m + reinforce;
    }
    return { mono, monoUsed: "mid-priority", monoWhy: "Mid-priority: mostly mid with gentle anti-cancellation reinforcement." };
  }
}

async function decodeAnalyseConvertToMono(file, monoPref="auto"){
  const { sampleRate, channelCount, left, right } = await decodeToChannels(file);

  // Already mono (or effectively mono) -> return unchanged
  if (channelCount < 2 || !right){
    return { data: left.slice(0), sampleRate, monoUsed: "mono", monoWhy: "Source is already mono." };
  }

  // Choose method
  let mode = String(monoPref || "auto").toLowerCase();
  let reason = "";

  if (mode === "auto"){
    const a = analyseStereoAndChooseMode(left, right, sampleRate);
    mode = a.chosen;
    reason = a.why;
  } else if (mode === "simple sum" || mode === "sum" || mode === "simple"){
    mode = "simple";
    reason = "User selected Simple Sum.";
  } else if (mode === "low-safe" || mode === "lowsafe"){
    mode = "low-safe";
    reason = "User selected Low-safe.";
  } else if (mode === "mid-priority" || mode === "midpriority"){
    mode = "mid-priority";
    reason = "User selected Mid-priority.";
  } else {
    mode = "simple";
    reason = "Unknown mono mode; defaulting to Simple Sum.";
  }

  const converted = convertStereoToMonoWithMode(mode, left, right, sampleRate);

  // Prefer the analysis reason where available, otherwise the converter’s explanation
  const monoWhy = reason || converted.monoWhy || "";

  return { data: converted.mono, sampleRate, monoUsed: converted.monoUsed, monoWhy };
}

async function decodeSyxFile(file){
  try{
    const buf = await file.arrayBuffer();
    const res = await sdsDecodeSysex(buf);
    if (!res) return null;
    return {
      data: res.float32,
      sampleRate: res.sampleRate || 44100,
      name: res.name || "",
      slotNumber: res.slotNumber || 0,
    };
  }catch{
    return null;
  }
}

// Fills next free slot index (0..47); returns -1 if none
function nextFreeIndex(slots){
  for (let i=0;i<slots.length;i++){
    const s = slots[i];
    if (!(s.rawData && s.rawData.length)) return i;
  }
  return -1;
}

function nextFreeIndexFrom(slots, startIndex){
  const N = slots.length;
  for (let step=0; step<N; step++){
    const idx = (startIndex + step) % N;
    const s = slots[idx];
    if (!(s.rawData && s.rawData.length)) return idx;
  }
  return -1;
}

function loadIntoSlot(slotIndex, files, setSlots){
  const file = files[0];
  if (!file) return;
  decodeAnalyseConvertToMono(file, "auto")
    .then(({ data, sampleRate, monoUsed, monoWhy })=>{
      setSlots(prev=>{
        const ns = [...prev];
        const s = { ...(ns[slotIndex] || emptySlot()) };
        s.fileName = file.name;
        s.rawData = data;
        s.rawSR = sampleRate;
        s.edit = { start:0, end:data.length };
        if (!s.opts) s.opts = { normalize:true, rate:44100, x2:false, lofi22050:false }; // <<< CHANGED
        s.procData = null;
        s.procSR = s.opts.rate || 44100;
        s.rev = (s.rev || 0) + 1;
        s.monoConv = s.monoConv || "auto";
        s.monoUsed = monoUsed || "";
        s.monoWhy  = monoWhy  || "";
        ns[slotIndex] = s;
        return ns;
      });
    }).catch(()=> alert("Could not decode this audio file."));
}

async function loadManyIntoSlots(startIndex, files, setSlots, setBusy){
  // Turn on overlay first (and make sure we ALWAYS turn it off on early returns)
  setBusy?.({ on:true, label:"Analysing sample(s)…", pct: 0 });
  if (!files?.length){
    setBusy?.({ on:false, label:"Analysing sample(s)…", pct: 0 });
    return;
  }

  // Keep dialog selection order sensible
  const all = [...files].sort((a,b)=> a.name.localeCompare(b.name, undefined, { numeric:true, sensitivity:"base" }));

  const wavs = all.filter(isAudioFile);
  const syxs = all.filter(isSyxFile);

  const totalToProcess = (syxs?.length || 0) + (wavs?.length || 0);
  let done = 0;
  const bump = () => {
    done++;
    const pct = totalToProcess ? (done / totalToProcess) * 100 : 100;
    setBusy?.(b => ({ ...b, on:true, pct }));
  };

  // 1) Decode SYX
  const decodedSyx = [];
  for (const f of syxs){
    try{
      const r = await decodeSyxFile(f);
      if (r) decodedSyx.push({ file:f, ...r });
    }catch{}
    bump();
  }

  // 2) Place numbered SYX (1..48) exactly
  const numberedSyx = decodedSyx.filter(it => it.slotNumber>=1 && it.slotNumber<=48);
  const unnumberedSyx = decodedSyx.filter(it => !(it.slotNumber>=1 && it.slotNumber<=48));

  if (numberedSyx.length){
    setSlots(prev=>{
      const ns = prev.map(s=>({...s}));
      for (const it of numberedSyx){
        const idx = it.slotNumber - 1;
        ns[idx] = {
          ...(ns[idx] || emptySlot()),
          fileName: it.file?.name || `${it.name||"sample"}.syx`,
          name: it.name || ns[idx]?.name || "",
          rawData: it.data,
          rawSR: it.sampleRate || 44100,
          edit: { start:0, end: it.data.length },
          opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, lofi22050:false },
          procData: null,
          procSR: ns[idx]?.opts?.rate || 44100,
          rev: (ns[idx]?.rev || 0) + 1,
        };
      }
      return ns;
    });
  }

  // 3) Decode WAV/AIFF/MP3 → mono
  const wavDecoded = [];
  for (const f of wavs){
    try{
      const pref = "auto";
      const { data, sampleRate, monoUsed, monoWhy } =
        await decodeAnalyseConvertToMono(f, pref);

      wavDecoded.push({
        file: f,
        data,
        sampleRate,
        monoUsed,
        monoWhy,
        name: f.name.replace(/\.[Ww][Aa][Vv]|\.AIF{1,2}|\.MP3$/i, "")
      });
    }catch{}
    bump();
  }

  // 4) Build remainder in user order
  const remainder = [
    ...unnumberedSyx.map(it => ({ kind:"syx", name: it.name, data: it.data, sampleRate: it.sampleRate, file: it.file })),
    ...wavDecoded.map(it => ({
      kind:"wav",
      name: it.name,
      data: it.data,
      sampleRate: it.sampleRate,
      monoUsed: it.monoUsed,
      monoWhy: it.monoWhy,
      file: it.file
    })),
  ];

  if (!remainder.length){
    setBusy?.({ on:false, label:"Analysing sample(s)…", pct: 0 });
    return;
  }

  // 5) Place remainder starting at the clicked slot, wrapping and skipping filled slots
  setSlots(prev=>{
    const ns = prev.map(s=>({...s}));
    let cursor = startIndex;
    for (const it of remainder){
      const idx = nextFreeIndexFrom(ns, cursor);
      if (idx < 0) break;
      ns[idx] = {
        ...(ns[idx] || emptySlot()),
        fileName: it.file?.name || (it.kind==="wav" ? it.name + ".wav" : it.name + ".syx"),
        name: it.name || ns[idx]?.name || "",
        rawData: it.data,
        rawSR: it.sampleRate || 44100,
        edit: { start:0, end: it.data.length },
        opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, lofi22050:false },
        procData: null,
        procSR: ns[idx]?.opts?.rate || 44100,
        rev: (ns[idx]?.rev || 0) + 1,
        monoConv: ns[idx]?.monoConv || "auto",
        monoUsed: it.monoUsed || (it.kind === "syx" ? "mono" : "simple"),
        monoWhy:  it.monoWhy  || (it.kind === "syx" ? "Imported from SYX" : ""),
      };
      cursor = (idx + 1) % ns.length;
    }
    return ns;
  });

  // Done
  setBusy?.({ on:false, label:"Analysing sample(s)…", pct: 0 });
}

/* ============================== Edit Modal ============================== */

function EditModal({ slotIndex, slot, onClose, onCommit }){
  const [name, setName] = useState(slot.name || "");
  const [start, setStart] = useState(slot.edit.start || 0);
  const [end, setEnd] = useState(slot.edit.end || (slot.rawData?.length || 0));
  const [opts, setOpts] = useState(slot.opts || { normalize:true, rate:44100, x2:false, lofi22050:false }); // <<< CHANGED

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
    canvas.width = Math.max(1, Math.floor(cssW * dpr));
    canvas.height = Math.max(1, Math.floor(cssH * dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W: cssW, H: cssH };
  }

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

  const spaceHeld = useRef(false);
  useEffect(()=>{
    function onKeyDown(e){
      if (e.key === "Escape"){ if (!dragState.current.dragging) onClose(); }
      if (e.code === "Space"){
        if (!spaceHeld.current){
          e.preventDefault();
          spaceHeld.current = true;
          togglePlay(optsRef.current);
        }else{
          e.preventDefault();
        }
      }
      // Enter commits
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

  // Select value: string for the special LoFi, otherwise the numeric rate as string
  const rateSelectValue = opts.lofi22050
    ? "22050_lofi"
    : String(opts.rate || 44100); // <<< NEW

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
                value={rateSelectValue}                                  // <<< CHANGED
                onChange={e=>{
                  const v = e.target.value;
                  if (v === "22050_lofi"){                                // <<< NEW
                    setOpts(o=>({ ...o, rate: 22050, lofi22050: true }));
                  } else {
                    const num = parseInt(v, 10);
                    setOpts(o=>({ ...o, rate: num, lofi22050: false }));
                  }
                }}
                style={{border:"1px solid var(--slate)", background:"#fff"}}
              >
                <option value="44100">44,100 Hz</option>
                <option value="32000">32,000 Hz</option>                 {/* <<< NEW */}
                <option value="22050">22,050 Hz</option>                 {/* <<< CHANGED (label only) */}
                <option value="22050_lofi">22,050 Hz (LoFi)</option>     {/* <<< NEW */}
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